// Disposable SQLite prepare-only reference. Not a production sandbox or compiler adapter.
#include <sqlite3.h>
#include <array>
#include <iostream>
#include <memory>
#include <stdexcept>
#include <string>
#include <string_view>

static void require(bool ok) { if (!ok) throw std::runtime_error("verification failed"); }
static void exec(sqlite3* db, const char* sql) { require(sqlite3_exec(db,sql,nullptr,nullptr,nullptr)==SQLITE_OK); }
using Stmt = std::unique_ptr<sqlite3_stmt,decltype(&sqlite3_finalize)>;
static int authorize(void*, int op, const char* table, const char*, const char* database, const char* trigger) {
    if (trigger) return SQLITE_DENY;
    if (op==SQLITE_SELECT) return SQLITE_OK;
    if (op!=SQLITE_READ && op!=SQLITE_INSERT && op!=SQLITE_UPDATE && op!=SQLITE_DELETE) return SQLITE_DENY;
    return table && database && std::string_view(table)=="items" && std::string_view(database)=="main" ? SQLITE_OK : SQLITE_DENY;
}
struct Metadata { int parameters, columns; bool readonly; };
static Metadata prepare(sqlite3* db, const std::string& sql) {
    if (sql.empty() || sql.size()>16384 || sql.find('\0')!=std::string::npos) throw std::invalid_argument("input");
    sqlite3_stmt* raw=nullptr;
    const char* tail=nullptr;
    int result=sqlite3_prepare_v3(db,sql.data(),static_cast<int>(sql.size()),SQLITE_PREPARE_NO_VTAB,&raw,&tail);
    Stmt stmt(raw,sqlite3_finalize);
    if (result!=SQLITE_OK || !stmt || !tail) throw std::invalid_argument("prepare");
    while (tail<sql.data()+sql.size() && std::string_view(" \t\r\n").find(*tail)!=std::string_view::npos) ++tail;
    if (tail!=sql.data()+sql.size()) throw std::invalid_argument("trailing input");
    // Deliberately no sqlite3_step on the candidate statement.
    return {sqlite3_bind_parameter_count(stmt.get()),sqlite3_column_count(stmt.get()),sqlite3_stmt_readonly(stmt.get())!=0};
}
static void unchanged(sqlite3* db) {
    sqlite3_stmt* raw=nullptr;
    require(sqlite3_prepare_v2(db,"SELECT id,name FROM items",-1,&raw,nullptr)==SQLITE_OK);
    Stmt stmt(raw,sqlite3_finalize);
    require(sqlite3_step(stmt.get())==SQLITE_ROW && sqlite3_column_int(stmt.get(),0)==1);
    require(std::string_view(reinterpret_cast<const char*>(sqlite3_column_text(stmt.get(),1)))=="original");
    require(sqlite3_step(stmt.get())==SQLITE_DONE);
}
int main() {
    sqlite3* raw=nullptr;
    require(sqlite3_open(":memory:",&raw)==SQLITE_OK);
    std::unique_ptr<sqlite3,decltype(&sqlite3_close)> db(raw,sqlite3_close);
    exec(raw,"CREATE TABLE items(id INTEGER PRIMARY KEY,name TEXT NOT NULL); INSERT INTO items VALUES(1,'original');");
    require(sqlite3_set_authorizer(raw,authorize,nullptr)==SQLITE_OK);
    const auto before=sqlite3_total_changes(raw);
    struct Case { const char* sql; Metadata expected; };
    const std::array<Case,5> cases{{
        {"SELECT name FROM items WHERE id=?",{1,1,true}},
        {"INSERT INTO items VALUES(?,?)",{2,0,false}},
        {"UPDATE items SET name=? WHERE id=?",{2,0,false}},
        {"DELETE FROM items WHERE id=?",{1,0,false}},
        {"UPDATE items SET name=? WHERE id=? RETURNING id",{2,1,false}}
    }};
    for (const auto& c:cases) {
        auto actual=prepare(raw,c.sql);
        require(actual.parameters==c.expected.parameters && actual.columns==c.expected.columns && actual.readonly==c.expected.readonly);
        require(sqlite3_total_changes(raw)==before); unchanged(raw);
    }
    const std::array<std::string,11> bad{{"SELECT missing FROM items","SELECT name FROM unknown","SELECT random()","PRAGMA user_version=9","CREATE TABLE x(id INT)","ATTACH DATABASE ':memory:' AS other","BEGIN","SELECT 1; SELECT 2","SELECT FROM items","",std::string("SELECT 1\0SELECT 2",17)}};
    for (const auto& sql:bad) {
        bool rejected=false;
        try { (void)prepare(raw,sql); } catch (const std::invalid_argument&) { rejected=true; }
        require(rejected && sqlite3_total_changes(raw)==before); unchanged(raw);
    }
    // Independent mutation control, only on this synthetic database.
    exec(raw,"UPDATE items SET name='control' WHERE id=1");
    require(sqlite3_total_changes(raw)==before+1);
    std::cout<<"SQLite "<<sqlite3_libversion()<<": five prepare-only metadata cases, eleven rejects, unchanged rows and explicit mutation control\n";
}
