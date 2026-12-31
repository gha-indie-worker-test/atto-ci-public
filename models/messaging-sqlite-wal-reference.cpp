// Test-only host reference. Fixed integer IDs/payloads; one conversation, two devices.
// No network, auth, production compiler, or power-loss proof.
// Reconnect fences old epochs; process crash alone does not revoke a persisted epoch.
#include <sqlite3.h>
#include <unistd.h>
#include <sys/wait.h>
#include <signal.h>
#include <cstdlib>
#include <filesystem>
#include <iostream>
#include <stdexcept>
#include <string>
using I=sqlite3_int64;
static int checks=0;
void check(bool b){++checks;if(!b)throw std::runtime_error("assertion "+std::to_string(checks));}
struct DB{
 sqlite3* p=nullptr;
 explicit DB(const std::string& path){if(sqlite3_open(path.c_str(),&p)!=SQLITE_OK){if(p)sqlite3_close(p);throw std::runtime_error("open");}sqlite3_busy_timeout(p,10000);exec("PRAGMA synchronous=FULL");}
 ~DB(){sqlite3_close(p);} DB(const DB&)=delete;
 void exec(const char* s){char* err=nullptr;if(sqlite3_exec(p,s,nullptr,nullptr,&err)!=SQLITE_OK){std::string e=err?err:"sql";sqlite3_free(err);throw std::runtime_error(e);}}
 I query(const char* sql,I a=0,I b=0,I c=0){sqlite3_stmt* st=nullptr;if(sqlite3_prepare_v2(p,sql,-1,&st,nullptr)!=SQLITE_OK)throw std::runtime_error(sqlite3_errmsg(p));I vals[]={a,b,c};for(int i=0;i<sqlite3_bind_parameter_count(st);++i)sqlite3_bind_int64(st,i+1,vals[i]);int rc=sqlite3_step(st);I v=rc==SQLITE_ROW?sqlite3_column_int64(st,0):sqlite3_changes(p);sqlite3_finalize(st);if(rc!=SQLITE_ROW&&rc!=SQLITE_DONE)throw std::runtime_error(sqlite3_errmsg(p));return v;}
 void begin(){exec("BEGIN IMMEDIATE");}void commit(){exec("COMMIT");}
 void init(){exec("PRAGMA journal_mode=WAL; CREATE TABLE log(seq INTEGER PRIMARY KEY, id INTEGER UNIQUE NOT NULL, body INTEGER NOT NULL); CREATE TABLE device(id INTEGER PRIMARY KEY, epoch INTEGER NOT NULL, ack INTEGER NOT NULL, offered INTEGER NOT NULL, CHECK(ack>=0 AND offered>=ack)); INSERT INTO device VALUES(1,0,0,0),(2,0,0,0)");}
 // Caller owns transaction. Return 1 append, 2 matching replay, 0 conflict.
 I append(I id,I body){if(id<=0||body<=0)return 0;I old=query("SELECT COALESCE((SELECT body FROM log WHERE id=?),0)",id);if(old)return old==body?2:0;return query("INSERT INTO log(id,body) VALUES(?,?)",id,body);}
 I connect(I d){return query("UPDATE device SET epoch=epoch+1,offered=ack WHERE id=? AND epoch<9223372036854775807 RETURNING epoch",d);}
 I offer(I d,I e){if(e<=0)return 0;return query("UPDATE device SET offered=offered+1 WHERE id=? AND epoch=? AND offered<(SELECT COALESCE(MAX(seq),0) FROM log)",d,e);}
 I ack(I d,I e,I s){if(e<=0||s<=0)return 0;return query("UPDATE device SET ack=?3 WHERE id=?1 AND epoch=?2 AND ack+1=?3 AND offered>=?3",d,e,s);}
 I cursor(I d){return query("SELECT ack FROM device WHERE id=?",d);}
};
struct Temp{std::string path;Temp(){char dir[]="/tmp/atto-msg-XXXXXX";if(!mkdtemp(dir))throw std::runtime_error("mkdtemp");path=std::string(dir)+"/store.db";}~Temp(){std::filesystem::remove_all(std::filesystem::path(path).parent_path());}};
void kill_boundary(const std::string& p,bool after,bool is_ack,I e){pid_t child=fork();if(child<0)throw std::runtime_error("fork");if(child==0){try{DB d(p);d.begin();I r=is_ack?d.ack(1,e,1):d.append(11,7);if(r!=1)_exit(81);if(after)d.commit();kill(getpid(),SIGKILL);_exit(82);}catch(...){_exit(83);}}int status=0;check(waitpid(child,&status,0)==child&&WIFSIGNALED(status)&&WTERMSIG(status)==SIGKILL);}
int wait_result(pid_t p){int s=0;check(waitpid(p,&s,0)==p&&WIFEXITED(s));return WEXITSTATUS(s);}
void race(const std::string&p,bool same){int gate[2];if(pipe(gate))throw std::runtime_error("pipe");pid_t ids[2];for(int i=0;i<2;++i){ids[i]=fork();if(ids[i]<0)throw std::runtime_error("fork");if(ids[i]==0){close(gate[1]);char c;if(read(gate[0],&c,1)!=1)_exit(90);close(gate[0]);try{DB d(p);d.begin();I r=d.append(12,same?8:8+i);d.commit();_exit(static_cast<int>(r));}catch(...){_exit(91);}}}close(gate[0]);check(write(gate[1],"xx",2)==2);close(gate[1]);int a=wait_result(ids[0]),b=wait_result(ids[1]);check((a==1&&b==(same?2:0))||(b==1&&a==(same?2:0)));DB d(p);check(d.query("SELECT COUNT(*) FROM log WHERE id=12")==1);}
int main(){
 for(int i=0;i<32;++i){Temp t;{DB d(t.path);d.init();}
 kill_boundary(t.path,false,false,0);{DB d(t.path);check(d.query("SELECT COUNT(*) FROM log")==0);}
 kill_boundary(t.path,true,false,0);I epoch=0;{DB d(t.path);check(d.query("SELECT COUNT(*) FROM log")==1);d.begin();check(d.append(11,7)==2);check(d.append(11,9)==0);check(d.append(0,7)==0);check(d.append(19,0)==0);check(d.offer(1,0)==0);check(d.ack(1,0,1)==0);epoch=d.connect(1);check(epoch==1);check(d.ack(1,epoch,1)==0);check(d.offer(1,epoch)==1);d.commit();}
 kill_boundary(t.path,false,true,epoch);{DB d(t.path);check(d.cursor(1)==0);check(d.cursor(2)==0);}
 kill_boundary(t.path,true,true,epoch);{DB d(t.path);check(d.cursor(1)==1);check(d.cursor(2)==0);d.begin();I e=d.connect(1);check(e==2);check(d.ack(1,epoch,1)==0);check(d.offer(1,epoch)==0);I e2=d.connect(2);check(e2==1);check(d.offer(2,e2)==1);check(d.ack(2,e2,1)==1);d.commit();check(d.cursor(1)==1&&d.cursor(2)==1);}
 race(t.path,i%2==0);
 }
 std::cout<<"PASS checks="<<checks<<" crash_boundaries=128 competing_process_races=32 SQLite="<<sqlite3_libversion()<<'\n';
}
