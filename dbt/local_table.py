"""Fixed local DuckDB operations used by Workshape's governed table preview."""

import json
import re
import sys
import time

import duckdb


def connect_local(database, read_only=False):
    # Retry opening the file while another local request holds it. Each operation still runs once.
    deadline = time.monotonic() + 3
    delay = 0.05
    while True:
        try:
            return duckdb.connect(database, read_only=read_only)
        except duckdb.IOException as error:
            remaining = deadline - time.monotonic()
            if "Could not set lock on file" not in str(error) or remaining <= 0:
                raise
            time.sleep(min(delay, remaining))
            delay = min(delay * 2, 0.4)


def identifier(value):
    if not isinstance(value, str) or not re.fullmatch(r"[a-z][a-z0-9_]{0,62}", value):
        raise ValueError("Invalid table identifier")
    return '"' + value + '"'


def row_scope(row_column, actor_id):
    if row_column:
        return [f"{identifier(row_column)} = ?"], [actor_id]
    return [], []


def own_row_exists(connection, actor_id):
    return connection.execute(
        "SELECT EXISTS (SELECT 1 FROM main.policy_rows WHERE requester_id = ?)", [actor_id]
    ).fetchone()[0]


def check_columns(database, models):
    missing = []
    with connect_local(database, read_only=True) as connection:
        connection.begin()
        for model in models:
            name = model["name"]
            table = identifier(name)
            try:
                fields = connection.execute(f"SELECT * FROM main.{table} LIMIT 0").description
            except (duckdb.CatalogException, duckdb.BinderException):
                missing.append(name)
                continue
            built_columns = {field[0].lower() for field in fields}
            missing.extend(f"{name}.{column}" for column in model["columns"] if column not in built_columns)
    return {"missing": missing}


def list_rows(database, request):
    model = identifier(request["model"])
    columns = request["columns"]
    if not isinstance(columns, list) or not 1 <= len(columns) <= 100:
        raise ValueError("Invalid columns")
    masked = set(request["masked"])
    visible = [name for name in columns if name not in masked]
    selected = [f'NULL AS {identifier(name)}' if name in masked else identifier(name) for name in columns]
    fixture = request["model"] == "policy_fixture"
    if fixture:
        selected.append('"row_version" AS "__ws_revision"')

    conditions, parameters = row_scope(request["row_column"], request["actor_id"])
    if request.get("row_id") is not None:
        if not fixture or "requester_id" not in visible:
            raise ValueError("Invalid row lookup")
        conditions.append('"requester_id" = ?')
        parameters.append(request["row_id"])
    if request["query"]:
        terms = [f"contains(lower(CAST({identifier(name)} AS VARCHAR)), lower(?))" for name in visible]
        conditions.append("(" + " OR ".join(terms or ["FALSE"]) + ")")
        parameters.extend([request["query"]] * len(terms))
    where = " WHERE " + " AND ".join(conditions) if conditions else ""

    sort = request.get("sort")
    order = [f"{identifier(name)} ASC NULLS LAST" for name in visible if name != sort]
    if sort:
        if sort not in visible:
            raise ValueError("Invalid sort column")
        direction = "DESC" if request["descending"] else "ASC"
        order.insert(0, f"{identifier(sort)} {direction} NULLS LAST")
    if fixture:
        order.append('"__ws_revision" ASC')
    order_by = ", ".join(order or ["1"])
    size = request["page_size"]
    sql = f'SELECT {", ".join(selected)} FROM main.{model}{where} ORDER BY {order_by} LIMIT ? OFFSET ?'
    with connect_local(database, read_only=True) as connection:
        connection.begin()
        try:
            count = connection.execute(f"SELECT COUNT(*) FROM main.{model}{where}", parameters).fetchone()[0]
            fetched = connection.execute(sql, parameters + [size, request["offset"]]).fetchall()
        except duckdb.CatalogException:
            return {"error": "not_built"}
        except duckdb.BinderException:
            return {"error": "columns_changed"}
        own_row = request["check_own_row"] and fixture and own_row_exists(connection, request["actor_id"])
    return {"columns": columns, "rows": [
        {"values": list(row[:len(columns)]), "revision": row[-1] if fixture else None}
        for row in fetched], "count": count, "ownRowPresent": bool(own_row)}


def inspect_access(database, request):
    model = identifier(request["model"])
    policies = request["policies"]
    actor_id = request["actor_id"]
    with connect_local(database, read_only=True) as connection:
        connection.begin()
        try:
            # Evaluate both scopes against the same snapshot and return only aggregate information.
            counts = []
            for policy in policies:
                if not policy["can_read"]:
                    counts.append({"visibleRows": 0, "ownRowPresent": False})
                    continue
                conditions, parameters = row_scope(policy["row_column"], actor_id)
                where = " WHERE " + " AND ".join(conditions) if conditions else ""
                count = connection.execute(f"SELECT COUNT(*) FROM main.{model}{where}", parameters).fetchone()[0]
                own_row = request["model"] == "policy_fixture" and policy["check_own_row"] and own_row_exists(connection, actor_id)
                counts.append({"visibleRows": count, "ownRowPresent": bool(own_row)})
        except duckdb.CatalogException:
            return {"error": "not_built"}
    return {"counts": counts}


def main():
    database = sys.argv[1]
    request = {"action": "init"} if len(sys.argv) > 2 and sys.argv[2] == "init" else json.load(sys.stdin)
    action = request.get("action")
    if action == "init":
        with connect_local(database) as connection:
            connection.execute("""CREATE TABLE IF NOT EXISTS main.policy_rows (
                requester_id VARCHAR PRIMARY KEY, answer VARCHAR NOT NULL, notes VARCHAR NOT NULL,
                row_version BIGINT NOT NULL)""")
            fields = {row[1] for row in connection.execute("PRAGMA table_info('policy_rows')").fetchall()}
            if "notes" not in fields:
                connection.execute("ALTER TABLE main.policy_rows ADD COLUMN notes VARCHAR NOT NULL DEFAULT ''")
            if connection.execute("SELECT COUNT(*) FROM main.policy_rows").fetchone()[0] == 0:
                connection.executemany("INSERT INTO main.policy_rows VALUES (?, ?, ?, 1)", [
                    ("employee_one", "synthetic_one", "Synthetic note one"),
                    ("employee_two", "synthetic_two", "Synthetic note two")])
        result = {"ok": True}
    elif action == "list":
        result = list_rows(database, request)
    elif action == "check_columns":
        result = check_columns(database, request["models"])
    elif action == "inspect":
        result = inspect_access(database, request)
    elif action in ("update", "create"):
        with connect_local(database) as connection:
            if action == "create":
                actor_id = request["actor_id"]
                if not isinstance(actor_id, str) or len(actor_id) > 100:
                    raise ValueError("Invalid row owner")
                existing = connection.execute("SELECT 1 FROM main.policy_rows WHERE requester_id = ?", [actor_id]).fetchone()
                if existing:
                    result = {"error": "exists"}
                else:
                    connection.execute("INSERT INTO main.policy_rows VALUES (?, 'New entry', '', 1)", [actor_id])
                    result = {"ok": True}
            else:
                row_id = request["row_id"]
                column = request["column"]
                revision = request["revision"]
                value = request["value"]
                if column not in ("answer", "notes") or not isinstance(row_id, str) or len(row_id) > 100 or \
                        not isinstance(revision, int) or revision < 1 or \
                        not isinstance(value, str) or len(value) > 500:
                    raise ValueError("Invalid cell update")
                current = connection.execute("SELECT row_version FROM main.policy_rows WHERE requester_id = ?", [row_id]).fetchone()
                if not current:
                    result = {"error": "missing"}
                elif current[0] != revision:
                    result = {"error": "stale"}
                else:
                    updated = connection.execute(
                        f"UPDATE main.policy_rows SET {column} = ?, row_version = row_version + 1 "
                        "WHERE requester_id = ? AND row_version = ? RETURNING row_version",
                        [value, row_id, revision]).fetchone()
                    result = {"ok": True, "revision": updated[0]} if updated else {"error": "stale"}
    else:
        raise ValueError("Invalid action")
    print(json.dumps(result, default=str))


if __name__ == "__main__":
    main()
