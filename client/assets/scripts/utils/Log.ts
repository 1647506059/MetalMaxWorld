/** UI framework logging; no dependency on the source game's AppConfig. */
export default class Log {
    static info = console.log.bind(console);
    static log = console.log.bind(console);
    static warn = console.warn.bind(console);
    static error = console.error.bind(console);
    static assert = console.assert.bind(console);
}
