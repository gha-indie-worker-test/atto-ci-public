// Host-only SQLite reference: one exclusive recovery authority, two devices.
// All transitions use serialized transactions; no network or cluster proof.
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
void require(bool ok){++checks;if(!ok)throw std::runtime_error("check "+std::to_string(checks));}
struct DB {
 sqlite3* db=nullptr;
 explicit DB(const std::string& path){if(sqlite3_open(path.c_str(),&db)!=SQLITE_OK){if(db)sqlite3_close(db);throw std::runtime_error("open");}sqlite3_busy_timeout(db,10000);exec("PRAGMA synchronous=FULL");}
 ~DB(){sqlite3_close(db);} DB(const DB&)=delete;
 void exec(const char* sql){if(sqlite3_exec(db,sql,nullptr,nullptr,nullptr)!=SQLITE_OK)throw std::runtime_error(sqlite3_errmsg(db));}
 I run(const char* sql,I a=0,I b=0,I c=0,I d=0){sqlite3_stmt* s=nullptr;if(sqlite3_prepare_v2(db,sql,-1,&s,nullptr)!=SQLITE_OK)throw std::runtime_error(sqlite3_errmsg(db));I args[]={a,b,c,d};for(int i=0;i<sqlite3_bind_parameter_count(s);++i)if(sqlite3_bind_int64(s,i+1,args[i])!=SQLITE_OK){sqlite3_finalize(s);throw std::runtime_error("bind");}int rc=sqlite3_step(s);I result=0;if(rc==SQLITE_ROW){result=sqlite3_column_int64(s,0);rc=sqlite3_step(s);}if(rc!=SQLITE_DONE){sqlite3_finalize(s);throw std::runtime_error(sqlite3_errmsg(db));}sqlite3_finalize(s);return result;}
 void begin(){exec("BEGIN IMMEDIATE");} void commit(){exec("COMMIT");}
 void init(){exec("PRAGMA journal_mode=WAL; CREATE TABLE authority(epoch INTEGER NOT NULL CHECK(epoch>=1)); INSERT INTO authority VALUES(1); CREATE TABLE device(id INTEGER PRIMARY KEY, epoch INTEGER NOT NULL CHECK(epoch>=0), boot INTEGER NOT NULL, ack INTEGER NOT NULL, offered INTEGER NOT NULL, CHECK(ack>=0 AND offered>=ack)); INSERT INTO device VALUES(1,0,0,0,0),(2,0,0,0,0); CREATE TABLE log(seq INTEGER PRIMARY KEY); INSERT INTO log VALUES(1),(2);");}
 // Return zero on failed CAS or exhaustion; no other writes in that transaction.
 I recover(I expected){return run("UPDATE authority SET epoch=epoch+1 WHERE epoch=? AND epoch<9223372036854775807 RETURNING epoch",expected);}
 I connect(I id,I boot){return run("UPDATE device SET epoch=epoch+1,boot=?2,offered=ack WHERE id=?1 AND epoch<9223372036854775807 AND ?2=(SELECT epoch FROM authority) RETURNING epoch",id,boot);}
 I offer(I id,I boot,I epoch){if(epoch<=0||boot<=0)return 0;return run("UPDATE device SET offered=offered+1 WHERE id=?1 AND boot=?2 AND epoch=?3 AND ?2=(SELECT epoch FROM authority) AND offered<(SELECT MAX(seq) FROM log) RETURNING offered",id,boot,epoch);}
 I ack(I id,I boot,I epoch,I seq){if(epoch<=0||boot<=0||seq<=0)return 0;return run("UPDATE device SET ack=?4 WHERE id=?1 AND boot=?2 AND epoch=?3 AND ?2=(SELECT epoch FROM authority) AND ack+1=?4 AND offered>=?4 RETURNING ack",id,boot,epoch,seq);}
 I boot(){return run("SELECT epoch FROM authority");} I cursor(I id){return run("SELECT ack FROM device WHERE id=?",id);}
};
struct Tmp {std::string p;Tmp(){char d[]="/tmp/atto-fence-XXXXXX";if(!mkdtemp(d))throw std::runtime_error("mkdtemp");p=std::string(d)+"/state.db";}~Tmp(){std::filesystem::remove_all(std::filesystem::path(p).parent_path());}};
void killed(const std::string& p,bool after){pid_t pid=fork();if(pid<0)throw std::runtime_error("fork");if(!pid){try{DB d(p);d.begin();if(d.recover(1)!=2)_exit(81);if(after)d.commit();kill(getpid(),SIGKILL);_exit(82);}catch(...){_exit(83);}}int s=0;require(waitpid(pid,&s,0)==pid&&WIFSIGNALED(s)&&WTERMSIG(s)==SIGKILL);}
void compete(const std::string& p){int gate[2];if(pipe(gate))throw std::runtime_error("pipe");pid_t ids[2];for(int i=0;i<2;++i){ids[i]=fork();if(ids[i]<0)throw std::runtime_error("fork");if(!ids[i]){close(gate[1]);char c;if(read(gate[0],&c,1)!=1)_exit(90);close(gate[0]);try{DB d(p);d.begin();I x=d.recover(2);d.commit();_exit(x==3?3:x==0?0:91);}catch(...){_exit(92);}}}close(gate[0]);require(write(gate[1],"xx",2)==2);close(gate[1]);int result[2];for(int i=0;i<2;++i){int s=0;require(waitpid(ids[i],&s,0)==ids[i]&&WIFEXITED(s));result[i]=WEXITSTATUS(s);}require((result[0]==3&&result[1]==0)||(result[0]==0&&result[1]==3));}
int main(){for(int i=0;i<32;++i){Tmp t;{DB d(t.p);d.init();d.begin();require(d.connect(1,1)==1);require(d.connect(2,1)==1);require(d.offer(1,1,1)==1);require(d.ack(1,1,1,1)==1);require(d.offer(1,1,1)==2);require(d.offer(2,1,1)==1);d.commit();}
 killed(t.p,false);{DB d(t.p);require(d.boot()==1);require(d.cursor(1)==1&&d.cursor(2)==0);}
 killed(t.p,true);{DB d(t.p);require(d.boot()==2);d.begin();require(d.ack(1,1,1,2)==0);require(d.ack(2,1,1,1)==0);require(d.offer(2,1,1)==0);require(d.connect(1,1)==0);require(d.connect(99,2)==0);require(d.recover(1)==0);require(d.connect(1,2)==2);require(d.ack(1,2,2,2)==0);require(d.offer(1,2,2)==2);require(d.ack(1,2,2,2)==2);require(d.cursor(2)==0);require(d.connect(2,2)==2);require(d.offer(2,2,2)==1);require(d.ack(2,2,2,1)==1);d.commit();}
 compete(t.p);{DB d(t.p);require(d.boot()==3);d.begin();require(d.offer(2,2,2)==0);require(d.ack(2,2,2,2)==0);require(d.cursor(1)==2&&d.cursor(2)==1);d.exec("UPDATE authority SET epoch=9223372036854775807; UPDATE device SET epoch=9223372036854775807 WHERE id=1");require(d.recover(9223372036854775807LL)==0);require(d.connect(1,9223372036854775807LL)==0);d.commit();require(d.boot()==9223372036854775807LL);}}
 std::cout<<"PASS checks="<<checks<<" crash_boundaries=64 recovery_races=32 sqlite="<<sqlite3_libversion()<<'\n';}
