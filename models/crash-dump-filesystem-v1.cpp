// Host-only POSIX crash-prefix experiment; process exit is not power loss.
#define main candidate_test_main
#include "crash-dump-reference-v1.cpp"
#undef main
#include <fcntl.h>
#include <sys/stat.h>
#include <cstring>

static void child_write(int fd, const Byte* data, std::size_t n) {
    while(n){const auto k=write(fd,data,n);if(k<0&&errno==EINTR)continue;if(k<=0)_exit(3);data+=k;n-=static_cast<std::size_t>(k);}
}
static void child_publish(int dir,const Dump& d,std::size_t prefix,unsigned stage){
    int fd=openat(dir,"pending",O_WRONLY|O_CREAT|O_EXCL|O_NOFOLLOW,0600);
    if(fd<0)_exit(4);
    child_write(fd,d.data(),prefix);
    if(stage==0)_exit(42);
    if(prefix!=N||fsync(fd)||close(fd))_exit(5);
    if(stage==1)_exit(42);
    if(renameat(dir,"pending",dir,"complete"))_exit(6);
    if(stage==2)_exit(42);
    if(fsync(dir))_exit(7);
    _exit(42);
}
static bool read_dump(int dir,const char* name,const Build& b,Evidence& e){
    int fd=openat(dir,name,O_RDONLY|O_NOFOLLOW|O_NONBLOCK);if(fd<0)return false;
    struct stat st{};if(fstat(fd,&st)||!S_ISREG(st.st_mode)||st.st_size!=static_cast<off_t>(N)){close(fd);return false;}
    Dump d{};std::size_t n=0;
    while(n<N){auto k=read(fd,d.data()+n,N-n);if(k<0&&errno==EINTR)continue;if(k<=0)break;n+=static_cast<std::size_t>(k);}
    Byte extra{};ssize_t tail;do{tail=read(fd,&extra,1);}while(tail<0&&errno==EINTR);
    close(fd);return n==N&&tail==0&&decode(d.data(),n,b,e)==Status::complete;
}
static void run_child(int dir,const Dump& d,std::size_t prefix,unsigned stage){
    const auto pid=fork();require(pid>=0);if(pid==0)child_publish(dir,d,prefix,stage);
    int status;pid_t got;do{got=waitpid(pid,&status,0);}while(got<0&&errno==EINTR);
    require(got==pid&&WIFEXITED(status)&&WEXITSTATUS(status)==42);
}
static void experiment(const Build& b,std::size_t prefix,unsigned stage,bool prior){
    char path[]="/tmp/atto-crash-prefix-XXXXXX";require(mkdtemp(path)!=nullptr);
    const int dir=open(path,O_RDONLY|O_DIRECTORY|O_CLOEXEC);require(dir>=0);
    if(prior)run_child(dir,encode(b,{11,21}),N,3);
    run_child(dir,encode(b,{12,22}),prefix,stage);
    Evidence e{7,9};const bool visible=read_dump(dir,"complete",b,e);
    require(visible==(prior||stage>=2));
    if(stage>=2)require(e.actor==12&&e.generation==22);
    else if(prior)require(e.actor==11&&e.generation==21);
    else require(e.actor==7&&e.generation==9);
    if(stage<2)require(unlinkat(dir,"pending",0)==0);
    else {errno=0;require(faccessat(dir,"pending",F_OK,0)==-1&&errno==ENOENT);}
    if(visible)require(unlinkat(dir,"complete",0)==0);
    require(close(dir)==0);require(rmdir(path)==0);
}
int main(){
    Build b{};for(std::size_t i=0;i<b.size();++i)b[i]=static_cast<Byte>(i+1);
    unsigned scenarios=0;
    for(bool prior:{false,true}){
        for(std::size_t n=0;n<=N;++n){experiment(b,n,0,prior);++scenarios;}
        for(unsigned stage=1;stage<=3;++stage){experiment(b,N,stage,prior);++scenarios;}
    }
    std::printf("%u assertions; %u filesystem exit scenarios passed\n",checks,scenarios);
}
