import type { DataSourceRecord } from '../../meta/types.ts'
import type { DefaultSQLAdapter } from '../../adapters/database/sql/default-sql-adapter/DefaultSQLAdapter.ts'

const pg = {
  sessions:
    'SELECT pid, usename, state, (now()-query_start)::text AS elapsed, wait_event, left(query,512) AS query FROM pg_stat_activity WHERE datname=current_database() AND pid<>pg_backend_pid() ORDER BY query_start',
  locks:
    'SELECT a.pid AS waiting, b.pid AS blocking, a.wait_event, (now()-a.query_start)::text AS elapsed, left(a.query,512) AS waiting_query, left(b.query,512) AS blocking_query FROM pg_stat_activity a CROSS JOIN LATERAL unnest(pg_blocking_pids(a.pid)) p JOIN pg_stat_activity b ON b.pid=p WHERE a.datname=current_database()',
  storage:
    'SELECT relname AS name,n_live_tup AS estimated_rows, pg_table_size(relid) AS table_bytes,pg_indexes_size(relid) AS index_bytes,pg_total_relation_size(relid) AS total_bytes FROM pg_stat_user_tables WHERE schemaname=$1 ORDER BY total_bytes DESC',
  users:
    "SELECT rolname AS name,rolcanlogin AS login,rolsuper AS privileged,rolconnlimit AS connection_limit FROM pg_roles WHERE rolname NOT LIKE 'pg\\_%' ORDER BY rolname",
  grants:
    'SELECT grantee,table_name,privilege_type,is_grantable FROM information_schema.table_privileges WHERE table_schema=$1 ORDER BY grantee,table_name',
}
const mysql = {
  sessions:
    'SELECT ID AS pid,USER,HOST,COMMAND,TIME,STATE,LEFT(INFO,512) AS query_text FROM information_schema.PROCESSLIST WHERE DB=DATABASE() AND ID<>CONNECTION_ID() ORDER BY TIME DESC',
  locks:
    'SELECT waiting_pid AS waiting,blocking_pid AS blocking,locked_table_name,wait_age,waiting_query,blocking_query FROM sys.innodb_lock_waits WHERE locked_table_schema=DATABASE()',
  storage:
    'SELECT TABLE_NAME AS name,TABLE_ROWS AS estimated_rows,DATA_LENGTH AS table_bytes,INDEX_LENGTH AS index_bytes,DATA_LENGTH+INDEX_LENGTH AS total_bytes FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() ORDER BY total_bytes DESC',
  users:
    'SELECT User AS name, Host AS host, Super_priv AS privileged,account_locked FROM mysql.user ORDER BY User,Host',
  grants:
    'SELECT GRANTEE,TABLE_NAME,PRIVILEGE_TYPE,IS_GRANTABLE FROM information_schema.TABLE_PRIVILEGES WHERE TABLE_SCHEMA=DATABASE() ORDER BY GRANTEE,TABLE_NAME',
}
export async function administer(db: DefaultSQLAdapter, source: DataSourceRecord, input: Record<string, unknown>) {
  const postgres = source.type === 'postgres'
  const schema = String(source.config.schema ?? 'public')
  const catalog = postgres ? pg : mysql
  const { action, pid, name, host, table, privilege } = input
  async function rows(key: keyof typeof catalog) {
    const sql = catalog[key]
    const result = await db.execute(sql, sql.includes('$1') ? [schema] : undefined)
    if (result.type !== 'SELECT') throw new Error('Missing catalog result')
    return result.rows
  }
  if (typeof action === 'string' && Object.hasOwn(catalog, action)) return rows(action as keyof typeof catalog)
  if (action === 'cancel') {
    if (
      typeof pid !== 'number' ||
      !Number.isSafeInteger(pid) ||
      pid <= 0 ||
      !(await rows('sessions')).some((r) => Number(r.pid) === pid)
    )
      throw new Error('Session no longer available')
    if (postgres) {
      const result = await db.execute(
        'SELECT pg_cancel_backend(pid) AS ok FROM pg_stat_activity WHERE pid=$1 AND datname=current_database() AND pid<>pg_backend_pid()',
        [pid],
      )
      if (result.type !== 'SELECT' || !result.rows[0]?.ok) throw new Error('Could not cancel session query')
    } else await db.execute('KILL QUERY ' + pid)
    return []
  }
  const quote = (identifier: string) => {
    const q = postgres ? '"' : String.fromCharCode(96)
    return q + identifier.replaceAll(q, q + q) + q
  }
  if (typeof name !== 'string' || !/^[a-zA-Z_][a-zA-Z0-9_-]{0,31}$/.test(name))
    throw new Error('Unsupported account name')
  if (action === 'create') {
    await db.execute(
      postgres
        ? 'CREATE ROLE ' + quote(name) + ' NOLOGIN'
        : 'CREATE USER ' + quote(name) + '@' + quote('localhost') + ' IDENTIFIED BY RANDOM PASSWORD ACCOUNT LOCK',
    )
    return []
  }
  const user = (await rows('users')).find((r) => r.name === name && (postgres || r.host === host))
  if (!user || user.privileged === true || user.privileged === 'Y') throw new Error('Account unavailable or privileged')
  const account = postgres ? quote(name) : quote(name) + '@' + quote(String(user.host))
  if (action === 'disable' || action === 'enable') {
    await db.execute(
      postgres
        ? 'ALTER ROLE ' + account + (action === 'enable' ? ' LOGIN' : ' NOLOGIN')
        : 'ALTER USER ' + account + (action === 'enable' ? ' ACCOUNT UNLOCK' : ' ACCOUNT LOCK'),
    )
    return []
  }
  if (
    (action !== 'grant' && action !== 'revoke') ||
    typeof privilege !== 'string' ||
    !['SELECT', 'INSERT', 'UPDATE', 'DELETE'].includes(privilege) ||
    typeof table !== 'string' ||
    !(await db.getTables()).some((t) => t.name === table)
  )
    throw new Error('Invalid permission')
  await db.execute(
    action.toUpperCase() +
      ' ' +
      privilege +
      ' ON ' +
      (postgres ? quote(schema) + '.' : '') +
      quote(table) +
      (action === 'grant' ? ' TO ' : ' FROM ') +
      account,
  )
  return []
}
