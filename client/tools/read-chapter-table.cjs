const fs = require('node:fs');
const path = require('node:path');

function chapterTableReader(directory) {
    const lineNumbers = new WeakMap();
    function readTable(name, expectedColumns) {
        const filename = path.join(directory, name);
        const source = new TextDecoder('utf-8', { fatal: true }).decode(fs.readFileSync(filename)).replace(/\r\n?/g, '\n');
        let line = 1, rowLine = 1, field = '', fields = [];
        let inQuotes = false, closedQuote = false, columns;
        const rows = [];
        function endField() {
            fields.push(field);
            field = '';
            closedQuote = false;
        }
        function endRow() {
            endField();
            if (fields.length > 1 || fields[0] !== '') {
                if (!columns) {
                    columns = fields;
                    if (new Set(columns).size !== columns.length || columns.some(column => !column))
                        throw Error(`${name}:${rowLine}: empty or duplicate column name`);
                    if (expectedColumns && (expectedColumns.length !== columns.length || expectedColumns.some(column => !columns.includes(column))))
                        throw Error(`${name}:${rowLine}: expected columns ${expectedColumns.join(', ')}`);
                } else {
                    if (fields.length > columns.length)
                        throw Error(`${name}:${rowLine}: expected at most ${columns.length} fields, got ${fields.length}`);
                    const row = Object.fromEntries(columns.map((column, index) => [column, fields[index] ?? '']));
                    lineNumbers.set(row, rowLine);
                    rows.push(row);
                }
            }
            fields = [];
            rowLine = line + 1;
        }
        for (let index = 0; index < source.length; index++) {
            const char = source[index];
            if (inQuotes) {
                if (char === '"' && source[index + 1] === '"') {
                    field += '"';
                    index++;
                } else if (char === '"') {
                    inQuotes = false;
                    closedQuote = true;
                } else field += char;
            } else if (char === '\t') endField();
            else if (char === '\n') endRow();
            else if (closedQuote) throw Error(`${name}:${line}: expected a tab or line break after a quoted field`);
            else if (char === '"' && field === '') inQuotes = true;
            else field += char;
            if (char === '\n') line++;
        }
        if (inQuotes) throw Error(`${name}:${rowLine}: unclosed quoted field`);
        if (fields.length || field || closedQuote) endRow();
        if (!columns) throw Error(`${name}: missing header`);
        return rows;
    }
    readTable.lineNumber = row => lineNumbers.get(row);
    return readTable;
}

module.exports = { chapterTableReader };
