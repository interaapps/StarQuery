import type { SQLTableColumn } from '../../types/sql'
import type { Relation } from '../../datasources/shared-sql/relations'
import type { Snapshot } from './result-data'

export const targets = [
  'TypeScript Interface',
  'Zod Schema',
  'Drizzle Schema',
  'Prisma Model',
  'Kotlin Data Class',
  'Java Entity',
  'Go Struct',
  'Python Pydantic Model',
] as const
const kinds = {
  int: ['number', 'number().int()', 'integer', 'Int', 'Int', 'Integer', 'int', 'int'],
  long: ['bigint', 'bigint()', 'bigint', 'BigInt', 'Long', 'Long', 'int64', 'int'],
  float: ['number', 'number()', 'doublePrecision', 'Float', 'Double', 'Double', 'float64', 'float'],
  decimal: [
    'string',
    'string()',
    'numeric',
    'Decimal',
    'BigDecimal',
    'BigDecimal',
    'string',
    'Decimal',
  ],
  bool: ['boolean', 'boolean()', 'boolean', 'Boolean', 'Boolean', 'Boolean', 'bool', 'bool'],
  time: [
    'Date',
    'date()',
    'timestamp',
    'DateTime',
    'LocalDateTime',
    'LocalDateTime',
    'time.Time',
    'datetime',
  ],
  date: ['string', 'string()', 'date', 'DateTime', 'LocalDate', 'LocalDate', 'time.Time', 'date'],
  json: ['unknown', 'unknown()', 'jsonb', 'Json', 'Any', 'Object', 'any', 'Any'],
  text: ['string', 'string()', 'text', 'String', 'String', 'String', 'string', 'str'],
  binary: [
    'Uint8Array',
    'instanceof(Uint8Array)',
    'bytea',
    'Bytes',
    'ByteArray',
    'byte[]',
    '[]byte',
    'bytes',
  ],
}
function kind(type: string, values: unknown[]): keyof typeof kinds {
  const t = type.toLowerCase()
  if (/bool|tinyint\(1\)/.test(t)) return 'bool'
  if (/bigint|int8|bigserial/.test(t)) return 'long'
  if (/^(?:tiny|medium|small)?int|serial/.test(t)) return 'int'
  if (/numeric|decimal|money/.test(t)) return 'decimal'
  if (/float|double|real/.test(t)) return 'float'
  if (/timestamp|datetime/.test(t)) return 'time'
  if (t === 'date') return 'date'
  if (/json|\[\]/.test(t)) return 'json'
  if (/bytea|binary|blob/.test(t)) return 'binary'
  if (type) return 'text'
  const present = values.filter((v) => v != null)
  if (!present.length) return 'json'
  if (present.every((v) => typeof v === 'number'))
    return present.every(Number.isInteger) ? 'int' : 'float'
  if (present.every((v) => typeof v === 'boolean')) return 'bool'
  return present.every((v) => typeof v === 'string') ? 'text' : 'json'
}
const quote = JSON.stringify
function identifier(value: string) {
  const name = value.replace(/[^\w]+/g, '_').replace(/^(?=\d)/, 'field_') || 'field'
  return /^(class|for|type|val|var|fun|public|private|import|from|def|is|as|new|in|object|return|default|enum|package|interface|switch|if|else|when|while|void|static|model|extends|int|long|float|boolean|double|case|break|continue|try|catch|finally|throw|this|super|native|const|final|abstract|null|true|false)$/.test(
    name,
  )
    ? name + '_'
    : name
}
const pascal = (s: string) =>
  identifier(s)
    .split('_')
    .map((v) => v.charAt(0).toUpperCase() + v.slice(1))
    .join('') || 'RecordModel'
export function generate(
  snapshot: Snapshot,
  target: (typeof targets)[number],
  name: string,
  metadata: SQLTableColumn[] = [],
  links: Relation[] = [],
) {
  const model = pascal(name),
    idx = targets.indexOf(target)
  const used = new Set<string>()
  const fields = snapshot.columns.map((key, i) => {
    const col = metadata.find((c) => c.field === key)
    const values = col?.type ? [] : snapshot.rows.slice(0, 500).map((r) => r[key])
    const k = kind(col?.type ?? '', values)
    let id = idx === 6 ? pascal(key) : identifier(key)
    while (used.has(id)) id += '_' + i
    used.add(id)
    return {
      key,
      id,
      k,
      type: kinds[k][idx],
      nullable:
        !col?.primaryKey && (col?.nullable ?? (!values.length || values.some((v) => v == null))),
      pk: col?.primaryKey,
      auto: col?.autoIncrement,
    }
  })
  const refs = links.filter(
    (link) => link.table === name && link.columns.every((c) => snapshot.columns.includes(c)),
  )
  const comments = refs.map(
    (l) =>
      (idx === 7 ? '# ' : '// ') +
      l.columns.map(quoteKey).join(', ') +
      ' → ' +
      quote(l.referencedTable) +
      ' (' +
      l.referencedColumns.map(quoteKey).join(', ') +
      ')',
  )
  function quoteKey(s: string) {
    return quote(s)
  }
  const keys = fields.filter((f) => f.pk)
  const body = fields.map(({ key, id, k, type, nullable, pk, auto }) => {
    const q = quote(key)
    switch (idx) {
      case 0:
        return q + ': ' + type + (nullable ? ' | null' : '')
      case 1:
        return q + ': z.' + type + (nullable ? '.nullable()' : '') + ','
      case 2:
        return (
          id +
          ': ' +
          (auto && k === 'int' ? 'serial' : type) +
          '(' +
          q +
          (k === 'long' ? ', { mode: "bigint" }' : '') +
          ')' +
          (pk && keys.length === 1 ? '.primaryKey()' : !nullable ? '.notNull()' : '') +
          ','
        )
      case 3:
        return (
          id +
          ' ' +
          type +
          (nullable ? '?' : '') +
          (pk && keys.length === 1 ? ' @id' : '') +
          (auto ? ' @default(autoincrement())' : '') +
          (id !== key ? ' @map(' + q + ')' : '')
        )
      case 4:
        return (
          (id !== key ? '@SerialName(' + q + ') ' : '') +
          'val ' +
          id +
          ': ' +
          type +
          (nullable ? '?' : '') +
          ','
        )
      case 5:
        return (
          (pk ? '@Id\n  ' : '') +
          (auto ? '@GeneratedValue(strategy = GenerationType.IDENTITY)\n  ' : '') +
          '@Column(name = ' +
          q +
          ', nullable = ' +
          nullable +
          ')\n  public ' +
          type +
          ' ' +
          id +
          ';'
        )
      case 6:
        return (
          id + ' ' + (nullable ? '*' : '') + type + ' `json:' + q.split('`').join('\\u0060') + '`'
        )
      default:
        return (
          id +
          ': ' +
          type +
          (nullable ? ' | None' : '') +
          (id !== key ? ' = Field(alias=' + q + ')' : '')
        )
    }
  })
  const drizzle = new Set(fields.map((f) => (f.auto && f.k === 'int' ? 'serial' : kinds[f.k][2])))
  if (drizzle.delete('bytea')) drizzle.add('customType')
  if (keys.length > 1) drizzle.add('primaryKey')
  if (refs.length) drizzle.add('foreignKey')
  const pgKeys = [
    ...(keys.length > 1
      ? ['primaryKey({ columns: [' + keys.map((f) => 't.' + f.id).join(', ') + '] })']
      : []),
    ...refs.map(
      (l) =>
        'foreignKey({ columns: [' +
        l.columns.map((c) => 't.' + identifier(c)).join(', ') +
        '], foreignColumns: [' +
        l.referencedColumns
          .map(
            (c) =>
              (l.referencedTable === name ? 't' : pascal(l.referencedTable)) + '.' + identifier(c),
          )
          .join(', ') +
        '] })',
    ),
  ]
  if (idx === 3) {
    if (keys.length > 1) body.push('@@id([' + keys.map((f) => f.id).join(', ') + '])')
    for (const l of refs)
      body.push(
        identifier(l.columns.join('_') + '_ref') +
          ' ' +
          pascal(l.referencedTable) +
          (fields.some((f) => l.columns.includes(f.key) && f.nullable) ? '?' : '') +
          ' @relation(fields: [' +
          l.columns.map(identifier).join(', ') +
          '], references: [' +
          l.referencedColumns.map(identifier).join(', ') +
          '])',
      )
    body.push('@@map(' + quote(name) + ')')
  }
  const headers = [
    'export interface ' + model + ' {',
    'import { z } from "zod"\n\nexport const ' + model + 'Schema = z.object({',
    'import { pgTable, ' +
      [...drizzle].join(', ') +
      ' } from "drizzle-orm/pg-core"\n' +
      (drizzle.has('customType')
        ? 'const bytea = customType<{ data: Uint8Array }>({ dataType: () => "bytea" })\n'
        : '') +
      '\nexport const ' +
      model +
      ' = pgTable(' +
      quote(name) +
      ', {',
    'model ' + model + ' {',
    'import java.math.BigDecimal\nimport java.time.*\n' +
      (fields.some((f) => f.id !== f.key) ? 'import kotlinx.serialization.SerialName\n' : '') +
      '\ndata class ' +
      model +
      '(',
    'import jakarta.persistence.*;\nimport java.math.BigDecimal;\nimport java.time.*;\n\n@Entity\n@Table(name = ' +
      quote(name) +
      ')\npublic class ' +
      model +
      ' {',
    (fields.some((f) => f.type === 'time.Time') ? 'import "time"\n\n' : '') +
      'type ' +
      model +
      ' struct {',
    'from datetime import date, datetime\nfrom decimal import Decimal\nfrom typing import Any\nfrom pydantic import BaseModel, Field\n\nclass ' +
      model +
      '(BaseModel):',
  ]
  const end = [
    '}',
    '})',
    pgKeys.length ? '}, t => [\n  ' + pgKeys.join(',\n  ') + '\n])' : '})',
    '}',
    ')',
    '}',
    '}',
    '',
  ]
  return [
    ...comments,
    headers[idx],
    ...body.map((v) => (idx === 7 ? '    ' : '  ') + v),
    end[idx],
  ].join('\n')
}
