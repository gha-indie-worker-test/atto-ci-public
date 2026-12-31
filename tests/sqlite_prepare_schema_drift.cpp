// Synthetic schema drift reference; candidate statements are never stepped.
#include <sqlite3.h>
#include <iostream>
#include <memory>
#include <stdexcept>
#include <string>
#include <string_view>

using Db = std::unique_ptr<sqlite3,decltype(&sqlite3_close)>;
using Stmt = std::unique_ptr<sqlite3_stmt,decltype(&sqlite3_finalize)>;
static void require(bool ok) { if (!ok) throw std::runtime_error("schema drift witness"); }
static Db schema(const char* ddl) {
    sqlite3* raw=nullptr;
    int status=sqlite3_open(":memory:",&raw);
    Db db(raw,sqlite3_close); require(status==SQLITE_OK);
    require(sqlite3_exec(raw,ddl,nullptr,nullptr,nullptr)==SQLITE_OK);
    return db;
}
static Stmt prepare(sqlite3* db, const char* text) {
    sqlite3_stmt* raw=nullptr;
    int rc=sqlite3_prepare_v3(db,text,-1,SQLITE_PREPARE_NO_VTAB,&raw,nullptr);
    Stmt stmt(raw,sqlite3_finalize);
    if (rc!=SQLITE_OK) return Stmt(nullptr,sqlite3_finalize);
    return stmt;
}
int main() {
    auto expected=schema("CREATE TABLE items(id INTEGER PRIMARY KEY, name TEXT NOT NULL)");
    auto changed=schema("CREATE TABLE items(id INTEGER PRIMARY KEY, name INTEGER)");
    auto missing=schema("CREATE TABLE items(id INTEGER PRIMARY KEY)");
    const char* query="SELECT name FROM items WHERE id=? OR id=?";
    auto a=prepare(expected.get(),query), b=prepare(changed.get(),query), c=prepare(missing.get(),query);
    require(a && b && !c);
    require(sqlite3_column_count(a.get())==1 && sqlite3_column_count(b.get())==1);
    require(std::string_view(sqlite3_column_decltype(a.get(),0))=="TEXT");
    require(std::string_view(sqlite3_column_decltype(b.get(),0))=="INTEGER");
    require(sqlite3_bind_parameter_count(a.get())==2);
    auto repeated=prepare(expected.get(),"SELECT name FROM items WHERE id=:id OR id=:id");
    require(repeated && sqlite3_bind_parameter_count(repeated.get())==1);
    require(std::string_view(sqlite3_bind_parameter_name(repeated.get(),1))==":id");
    auto expr=prepare(expected.get(),"SELECT name || '' AS display FROM items");
    require(expr && sqlite3_column_decltype(expr.get(),0)==nullptr);
    auto optional=schema("CREATE TABLE items(id INTEGER PRIMARY KEY, name TEXT)");
    auto d=prepare(optional.get(),query);
    require(d && std::string_view(sqlite3_column_decltype(d.get(),0))=="TEXT");
    for(auto* db:{expected.get(),changed.get(),missing.get(),optional.get()}) require(sqlite3_total_changes(db)==0);
    std::cout<<"SQLite "<<sqlite3_libversion()<<": schema drift, missing column, repeated bind, expression metadata and nullable drift controls passed\n";
}
