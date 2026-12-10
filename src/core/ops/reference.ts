/**
 * The op language as text: the JSON shape of every op kind, the column and
 * type vocabulary, and the design conventions. Shared by the AI system prompt
 * and the MCP server's `describe_ops` tool, so both describe the same ops.
 */

export const COLUMN_SPEC = `{"name","type","nullable"?:bool (default false),"unique"?:bool,"default"?,"comment"?}`;

/** The JSON shape of each op kind: listed in the system prompt and repeated in retry feedback. */
export const OP_SHAPES: Record<string, string> = {
  addTable: `{"op":"addTable","name","columns":[ColumnSpec,...],"primaryKey"?:[column names],"comment"?}`,
  dropTable: `{"op":"dropTable","table"}`,
  renameTable: `{"op":"renameTable","table","to"}`,
  addColumn: `{"op":"addColumn","table","column":ColumnSpec,"after"?:column name}`,
  dropColumn: `{"op":"dropColumn","table","column"}`,
  renameColumn: `{"op":"renameColumn","table","column","to"}`,
  changeColumn: `{"op":"changeColumn","table","column","set":{"type"?,"nullable"?,"unique"?,"default"?:Default|null,"comment"?:string|null,"primaryKey"?:bool}}`,
  addRelation: `{"op":"addRelation","name"?,"from":{"table","columns"?:[fk columns on the child]},"to":{"table","columns"?:[referenced columns, default: its primary key]},"onDelete"?,"onUpdate"?,"cardinality"?:"1-1"|"1-N"|"N-N","through"?:junction table name}`,
  dropRelation: `{"op":"dropRelation","name"}`,
  addIndex: `{"op":"addIndex","table","columns":[names],"unique"?:bool,"name"?}`,
  dropIndex: `{"op":"dropIndex","table","name"}`,
  addEnum: `{"op":"addEnum","name","values":[strings]}`,
  changeEnum: `{"op":"changeEnum","enum","renameTo"?,"addValues"?,"removeValues"?,"renameValues"?:[{"from","to"}]}`,
  dropEnum: `{"op":"dropEnum","enum"}`,
};

export const OP_REFERENCE = `
Ops refer to tables, columns, enums, relations and indexes by NAME. They are applied in order, so later ops can use names created by earlier ops.

Column type (the "type" field) is one of:
  {"kind":"uuid"} {"kind":"string","length":N} {"kind":"text"} {"kind":"smallint"} {"kind":"int"} {"kind":"bigint"}
  {"kind":"decimal","precision":P,"scale":S} {"kind":"float"} {"kind":"double"} {"kind":"boolean"}
  {"kind":"date"} {"kind":"time"} {"kind":"timestamp","withTimezone":true|false} {"kind":"json"} {"kind":"binary"}
  {"kind":"enum","enum":"<enum name>"}
Default (optional "default" field): {"kind":"literal","value":<string|number|boolean|null>} | {"kind":"now"} | {"kind":"uuid"} | {"kind":"autoincrement"}
Column spec: ${COLUMN_SPEC}
Referential action: "cascade" | "restrict" | "setNull" | "setDefault" | "noAction"

Op kinds:
${Object.values(OP_SHAPES)
  .map((s) => `  ${s}`)
  .join("\n")}

Relations:
  - 1-N: add the FK column on the child first (addColumn or inside addTable), then addRelation from child.columns to the parent.
  - 1-1: same as 1-N with "cardinality":"1-1" (the FK column becomes unique).
  - N-N: a single addRelation with "cardinality":"N-N", no from.columns, and "through" set to the junction table name.
    It creates that table with both FKs as a composite primary key. Do not create the junction table yourself. Example:
    {"op":"addRelation","from":{"table":"students"},"to":{"table":"courses"},"cardinality":"N-N","through":"enrollments"}
  - FK column types must match the referenced column exactly (uuid -> uuid, int -> int, bigint -> bigint).
  - Dropping a table or column that a relation uses requires dropping that relation first.
`.trim();

export const CONVENTIONS = `
Conventions (follow the existing schema's style when it differs):
  - snake_case identifiers, plural table names (users, order_items), singular column names.
  - Every table gets a primary key, usually "id" {"kind":"uuid"} with default {"kind":"uuid"}; reuse the existing schema's id type if it uses int/bigint (then default {"kind":"autoincrement"}).
  - Foreign keys are named <singular parent>_id, have the parent key's type, and get an index (addIndex) unless they lead the primary key.
  - Add created_at (timestamp, default now) to new entity tables. Choose onDelete deliberately: "cascade" for owned children, "setNull" for optional links (the FK column must then be nullable), otherwise "restrict".
  - Prefer an enum for small fixed sets of states. Use decimal for money, never float.
  - Adding a NOT NULL column to an existing table needs a default, or make it nullable.
`.trim();
