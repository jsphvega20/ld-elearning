// handlers/db/capaSql.js - Capa SQL generica. Todo acceso a D1 pasa por aqui:
// ejecutar() centraliza el try/catch, transaccion() centraliza el batch() atomico.
// La Capa Consulta (handlers/*.js) nunca llama env.DB.prepare directamente.

export class ErrorSQL extends Error {
    constructor(mensaje, tipo, original) {
        super(mensaje);
        this.tipo = tipo;
        this.original = original;
    }
}

function interpretarErrorSQL(e) {
    if (e.message?.includes('UNIQUE')) return { tipo: 'UNIQUE', mensaje: 'Ya existe un registro con ese valor unico' };
    return { tipo: 'DESCONOCIDO', mensaje: 'Error al acceder a la base de datos' };
}

// Marca un valor como fragmento de SQL crudo (p. ej. AHORA_CR), no como dato a enlazar.
// El fragmento lo escribe el desarrollador en el codigo, nunca llega desde el usuario.
export class ExpresionSQL {
    constructor(fragmento) { this.fragmento = fragmento; }
}

export function expresion(fragmento) { return new ExpresionSQL(fragmento); }

// Punto unico de ejecucion de SQL crudo, con try/catch.
export async function ejecutar(db, sql, valores = [], modo = 'run') {
    try {
        const stmt = db.prepare(sql).bind(...valores);
        if (modo === 'all') return (await stmt.all()).results;
        if (modo === 'first') return await stmt.first();
        return await stmt.run();
    } catch (e) {
        const { tipo, mensaje } = interpretarErrorSQL(e);
        throw new ErrorSQL(mensaje, tipo, e);
    }
}

export async function insertar(db, tabla, datos) {
    const columnas = Object.keys(datos);
    const piezas = [];
    const valores = [];
    for (const columna of columnas) {
        const valor = datos[columna];
        if (valor instanceof ExpresionSQL) piezas.push(valor.fragmento);
        else { piezas.push('?'); valores.push(valor); }
    }
    const sql = `INSERT INTO ${tabla} (${columnas.join(', ')}) VALUES (${piezas.join(', ')})`;
    return ejecutar(db, sql, valores, 'run');
}

export async function actualizar(db, tabla, id, datos) {
    const sets = [];
    const valores = [];
    for (const columna of Object.keys(datos)) {
        const valor = datos[columna];
        if (valor instanceof ExpresionSQL) sets.push(`${columna} = ${valor.fragmento}`);
        else { sets.push(`${columna} = ?`); valores.push(valor); }
    }
    valores.push(id);
    return ejecutar(db, `UPDATE ${tabla} SET ${sets.join(', ')} WHERE id = ?`, valores, 'run');
}

export async function eliminar(db, tabla, id) {
    return ejecutar(db, `DELETE FROM ${tabla} WHERE id = ?`, [id], 'run');
}

// Para borrados con condicion compuesta (no por id solo).
export async function eliminarDonde(db, tabla, condicion, valores = []) {
    return ejecutar(db, `DELETE FROM ${tabla} WHERE ${condicion}`, valores, 'run');
}

// Todo o nada, sobre el batch() nativo de D1.
export async function transaccion(db, declaraciones) {
    try {
        const stmts = declaraciones.map(d => db.prepare(d.sql).bind(...(d.valores ?? [])));
        return await db.batch(stmts);
    } catch (e) {
        const { tipo, mensaje } = interpretarErrorSQL(e);
        throw new ErrorSQL(mensaje, tipo, e);
    }
}

// Builder de SELECT: tabla + columnas + condiciones + uniones + grupos, por metodos.
export class ConsultaSQL {
    constructor(db, tabla) {
        this.db = db;
        this.tabla = tabla;
        this._columnas = ['*'];
        this._joins = [];
        this._valoresJoins = [];
        this._condiciones = [];
        this._valoresCondiciones = [];
        this._grupos = [];
        this._orden = null;
    }
    columnas(...cols) { this._columnas = cols; return this; }
    // valor es opcional: para un ON con marcador propio (p. ej. "... AND rol_id = ?").
    // tipo acepta 'LEFT'/'RIGHT'/'INNER' (se le agrega "JOIN") o ya venir como 'JOIN'/'LEFT JOIN' completo.
    unir(tipo, tabla, on, valor) {
        const prefijo = /\bJOIN$/i.test(tipo.trim()) ? tipo.trim() : `${tipo} JOIN`;
        this._joins.push(`${prefijo} ${tabla} ON ${on}`);
        if (valor !== undefined) this._valoresJoins.push(valor);
        return this;
    }
    // valor puede ser un arreglo (para "columna IN (?, ?, ?)").
    condicion(fragmento, valor) {
        this._condiciones.push(fragmento);
        if (valor !== undefined) {
            if (Array.isArray(valor)) this._valoresCondiciones.push(...valor);
            else this._valoresCondiciones.push(valor);
        }
        return this;
    }
    agruparPor(...cols) { this._grupos = cols; return this; }
    ordenarPor(expr) { this._orden = expr; return this; }
    limitar(n) { this._limite = n; return this; }
    _armarSelect() {
        let sql = `SELECT ${this._columnas.join(', ')} FROM ${this.tabla}`;
        if (this._joins.length) sql += ' ' + this._joins.join(' ');
        if (this._condiciones.length) sql += ' WHERE ' + this._condiciones.join(' AND ');
        if (this._grupos.length) sql += ' GROUP BY ' + this._grupos.join(', ');
        if (this._orden) sql += ' ORDER BY ' + this._orden;
        if (this._limite !== undefined) sql += ' LIMIT ?';
        return sql;
    }
    get _valores() {
        const valores = [...this._valoresJoins, ...this._valoresCondiciones];
        if (this._limite !== undefined) valores.push(this._limite);
        return valores;
    }
    async obtenerTodos() { return ejecutar(this.db, this._armarSelect(), this._valores, 'all'); }
    async obtenerUno() { return ejecutar(this.db, this._armarSelect(), this._valores, 'first'); }
}
