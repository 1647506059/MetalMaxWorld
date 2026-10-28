"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
var __awaiter = (this && this.__awaiter) || function (thisArg, _arguments, P, generator) {
    function adopt(value) { return value instanceof P ? value : new P(function (resolve) { resolve(value); }); }
    return new (P || (P = Promise))(function (resolve, reject) {
        function fulfilled(value) { try { step(generator.next(value)); } catch (e) { reject(e); } }
        function rejected(value) { try { step(generator["throw"](value)); } catch (e) { reject(e); } }
        function step(result) { result.done ? resolve(result.value) : adopt(result.value).then(fulfilled, rejected); }
        step((generator = generator.apply(thisArg, _arguments || [])).next());
    });
};
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.onAfterMake = exports.onAfterBuild = exports.onBeforeBuild = exports.throwError = void 0;
const path_1 = __importStar(require("path"));
const fs_extra_1 = require("fs-extra");
const crypto_1 = __importDefault(require("crypto"));
var JsConfuser = require('js-confuser');
const terser_1 = require("terser");
const PACKAGE_NAME = 'buildversion';
function findLineString(text, searchString) {
    const lines = text.split('\n');
    for (let i = 0; i < lines.length; i++) {
        if (lines[i].includes(searchString)) {
            return { line: i + 1, text: lines[i] };
        }
    }
    return { line: -1 };
}
function replaceLine(text, lineNumber, newLine) {
    const lines = text.split('\n');
    if (lineNumber <= 0 || lineNumber > lines.length) {
        return text; // 行数无效，返回原始文本
    }
    lines[lineNumber - 1] = newLine; // 替换指定行
    return lines.join('\n'); // 重新组合文本
}
function replaceString(str, keyCode, replaceStr) {
    let line = findLine(str, keyCode);
    console.log(line);
    console.log(keyCode);
    if (line != -1) {
        str = replaceAtLine(str, line - 1, replaceStr);
    }
    return str;
}
function findLine(text, searchString) {
    const lines = text.split('\n');
    for (let i = 0; i < lines.length; i++) {
        if (lines[i].includes(searchString)) {
            return i + 1;
        }
    }
    return -1;
}
function replaceAtLine(text, lineNumber, insertString) {
    const lines = text.split('\n');
    if (lineNumber <= 0 || lineNumber > lines.length) {
        console.warn("替换失败");
    }
    else {
        lines[lineNumber] = insertString;
        console.log(lineNumber, insertString);
    }
    return lines.join('\n');
}
function log(...arg) {
    return console.log(`[${PACKAGE_NAME}] `, ...arg);
}
// let allAssets = [];
exports.throwError = true;
// export const load: BuildHook.load = async function () {
//     console.log(`[${PACKAGE_NAME}] Load cocos plugin example in builder.`);
//     allAssets = await Editor.Message.request('asset-db', 'query-assets');
// };
function calculateMD5(str) {
    const hash = crypto_1.default.createHash('md5');
    hash.update(str);
    return hash.digest('hex');
}
let encriptKey = "";
let encriptSign = "";
let isObsfuse = false;
let encriptEnable = false;
const onBeforeBuild = function (options, result) {
    return __awaiter(this, void 0, void 0, function* () {
        console.debug("onBeforeBuild options", options);
        isObsfuse = false;
        if (options.packages["buildversion"]) {
            isObsfuse = !!options.packages["buildversion"]["obsfatorCheckbox"];
            encriptKey = options.packages["buildversion"]["encriptKey"];
            encriptSign = options.packages["buildversion"]["encriptSign"];
            encriptEnable = options.packages["buildversion"]["encriptEnable"];
        }
        encriptKey = encriptKey ? encriptKey : "mmhy9527";
        encriptSign = encriptSign ? encriptSign : "mmhy5837";
        if (encriptEnable) {
            let filepath = path_1.default.join(Editor.Project.path, "/assets/scripts/extention/Download.ts");
            let code = (0, fs_extra_1.readFileSync)(filepath, 'utf8');
            let info = findLineString(code, "const ENCRYPT_KEY = ");
            if (info.line != -1) {
                code = replaceLine(code, info.line, `    const ENCRYPT_KEY = \"${encriptKey}\";`);
            }
            info = findLineString(code, "const ENCRYPT_SIGN = ");
            if (info.line != -1) {
                code = replaceLine(code, info.line, `    const ENCRYPT_SIGN = \"${encriptSign}\";`);
            }
            (0, fs_extra_1.writeFile)(filepath, code);
        }
        let filepath = path_1.default.join(Editor.Project.path, "/assets/scripts/config/BaseConfig.ts");
        if ((0, fs_extra_1.existsSync)(filepath)) {
            let code = (0, fs_extra_1.readFileSync)(filepath, 'utf8');
            let info = findLineString(code, "BUILD_HASH: string = ");
            if (info.line != -1) {
                let arr = info.text.replace(" ", "").split("=");
                let hash = calculateMD5(arr[1] + 1).substring(0, 6);
                code = replaceLine(code, info.line, `    BUILD_HASH: string = \"${hash}\";`);
                (0, fs_extra_1.writeFile)(filepath, code);
            }
        }
    
    });
};
exports.onBeforeBuild = onBeforeBuild;
// export const onBeforeCompressSettings: BuildHook.onBeforeCompressSettings = async function (options: ITaskOptions, result: IBuildResult) {
//     const pkgOptions = options.packages[PACKAGE_NAME];
//     if (pkgOptions.webTestOption) {
//         console.debug('webTestOption', true);
//     }
//     // Todo some thing
//     console.debug('get settings test', result.settings);
// };
// export const onAfterCompressSettings: BuildHook.onAfterCompressSettings = async function (options: ITaskOptions, result: IBuildResult) {
//     // Todo some thing
//     console.log('webTestOption', 'onAfterCompressSettings');
// };
const baseChars = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ';
function incrementName(currentName) {
    if (!currentName) {
        return 'a';
    }
    let nameArray = currentName.split('');
    let carry = 1;
    for (let i = nameArray.length - 1; i >= 0; i--) {
        let charIndex = baseChars.indexOf(nameArray[i]);
        charIndex += carry;
        if (charIndex >= baseChars.length) {
            carry = 1;
            charIndex = 0;
        }
        else {
            carry = 0;
        }
        nameArray[i] = baseChars[charIndex];
        if (carry === 0) {
            break;
        }
    }
    if (carry === 1) {
        nameArray.unshift('a');
    }
    return nameArray.join('');
}
function getDirFileByName(dir, name) {
    var list = (0, fs_extra_1.readdirSync)(dir);
    let lastPath = "";
    list.forEach(function (file) {
        var stat = (0, fs_extra_1.statSync)(dir + file);
        if (!(stat && stat.isDirectory())) {
            if ((0, path_1.extname)(file) == ".js" && file.indexOf(name) != -1) {
                lastPath = dir + file;
            }
        }
    });
    return lastPath;
}
function getIndexFilePath(options) {
    let dir = path_1.default.join(__dirname, `../../../build/${options.outputName}/assets/main/`);
    let jsfile = "";
    if ((0, fs_extra_1.existsSync)(dir)) {
        jsfile = getDirFileByName(dir, "index");
    }
    if (!jsfile || !(0, fs_extra_1.existsSync)(jsfile)) {
        dir = path_1.default.join(__dirname, `../../../build/${options.outputName}/subpackages/`);
        if ((0, fs_extra_1.existsSync)(dir)) {
            dir = path_1.default.join(__dirname, `../../../build/${options.outputName}/subpackages/main/`);
            if ((0, fs_extra_1.existsSync)(dir)) {
                jsfile = getDirFileByName(dir, "game");
            }
        }
    }
    if (!jsfile || !(0, fs_extra_1.existsSync)(jsfile)) {
        dir = path_1.default.join(__dirname, `../../../build/${options.outputName}/src/bundle-scripts/main/`);
        if ((0, fs_extra_1.existsSync)(dir)) {
            jsfile = getDirFileByName(dir, "index");
        }
    }
    return jsfile;
}
const onAfterBuild = function (options, result) {
    return __awaiter(this, void 0, void 0, function* () {
        console.debug("obfuscate:", isObsfuse);
        if (isObsfuse) {
            console.debug("obfuscate start");
            var counter = "";
            let jsfile = getIndexFilePath(options);
            let fileStr = (0, fs_extra_1.readFileSync)(jsfile, "utf8");
            let obfuscated = yield JsConfuser.obfuscate(fileStr, {
                target: "node",
                preset: false,
                objectExtraction: false,
                compact: false,
                hexadecimalNumbers: false,
                renameVariables: true,
                renameGlobals: true,
                identifierGenerator: function () {
                    counter = incrementName(counter);
                    return "$$" + counter;
                },
                controlFlowFlattening: false,
                globalConcealing: false,
                stringCompression: true,
                stringEncoding: false,
                stringSplitting: false,
                duplicateLiteralsRemoval: false,
                dispatcher: false,
                rgf: false,
                flatten: false,
                deadCode: false,
                calculator: false,
                lock: {
                    integrity: false, //确保源代码未被修改
                    selfDefending: false, //防止对代码使用美化器或格式化工具
                    antiDebug: true, //防调试
                    // 导致浏览器崩溃
                    countermeasures: false, //当触发锁时执行的自定义回调函数
                }
            });
            console.debug("obfuscate over");
            let output = yield (0, terser_1.minify)(obfuscated.code);
            console.debug("minify over");
            (0, fs_extra_1.writeFileSync)(jsfile, output.code);
            console.debug("writeFileSync over");
        }
        if (encriptEnable) {
            let CLASS = require("../encripter");
            let record = {
                buildType: options.platform,
                buildFloderPath: path_1.default.join(__dirname, `../../../build/${options.outputName}/`),
                encriptKey: encriptKey,
                encriptSign: encriptSign,
                needMixFilename: false,
                nameMixSign: "",
            };
            let tool = new CLASS(record);
            tool.startBuild();
        }
        if (options.platform == "web-desktop") {
            let filepath = path_1.default.join(__dirname, `../../../build/${options.outputName}/index.html`);
            let fileStr = (0, fs_extra_1.readFileSync)(filepath, "utf8");
            let line = findLine(fileStr, `<h1 class=\"header\">`);
            if (line != -1) {
                const lines = fileStr.split('\n');
                lines.splice(line - 1, 5);
                let addstr = (0, fs_extra_1.readFileSync)(path_1.default.join(__dirname, "../htmltext.txt"), "utf8");
                lines[line - 1] = addstr;
                (0, fs_extra_1.writeFileSync)(filepath, lines.join('\n'));
            }
        }
    });
};
exports.onAfterBuild = onAfterBuild;
// export const unload: BuildHook.unload = async function () {
//     console.log(`[${PACKAGE_NAME}] Unload cocos plugin example in builder.`);
// };
// export const onError: BuildHook.onError = async function (options, result) {
//     // Todo some thing
//     console.warn(`${PACKAGE_NAME} run onError`);
// };
// export const onBeforeMake: BuildHook.onBeforeMake = async function (root, options) {
//     console.log(`onBeforeMake: root: ${root}, options: ${options}`);
// };
const onAfterMake = function (root, options) {
    return __awaiter(this, void 0, void 0, function* () {
        console.debug(`onAfterMake: root: ${root}, options: ${options}`);
    });
};
exports.onAfterMake = onAfterMake;
// {
//     "name": "动动小脑袋",
//     "server": "https://llk-cdn.xyx.mmhygame.com/llk-ddxnd/wx/",
//     "platform": "wechatgame",
//     "buildPath": "project://build",
//     "debug": false,
//     "buildMode": "normal",
//     "mangleProperties": false,
//     "md5Cache": true,
//     "skipCompressTexture": false,
//     "sourceMaps": false,
//     "overwriteProjectSettings": {
//         "macroConfig": {
//             "cleanupImageCache": "on"
//         },
//         "includeModules": {
//             "physics": "inherit-project-setting",
//             "physics-2d": "inherit-project-setting",
//             "gfx-webgl2": "off"
//         }
//     },
//     "nativeCodeBundleMode": "asmjs",
//     "polyfills": {
//         "asyncFunctions": false
//     },
//     "experimentalEraseModules": false,
//     "startSceneAssetBundle": false,
//     "bundleConfigs": [ ],
//     "inlineEnum": true,
//     "useBuiltinServer": false,
//     "md5CacheOptions": {
//         "excludes": [ ],
//         "includes": [ ],
//         "replaceOnly": [ ],
//         "handleTemplateMd5Link": true
//     },
//     "mainBundleIsRemote": false,
//     "mainBundleCompressionType": "merge_dep",
//     "useSplashScreen": true,
//     "bundleCommonChunk": false,
//     "packAutoAtlas": true,
//     "startScene": "551ebdbe-8d46-4286-9969-904aeef31abc",
//     "outputName": "wechatgame-ddxnd",
//     "taskName": "动动小脑袋",
//     "scenes": [
//         {
//             "url": "db://assets/scene/game.scene",
//             "uuid": "3c82d342-19a9-460d-9115-78a8fc82d891"
//         },
//         {
//             "url": "db://assets/scene/load.scene",
//             "uuid": "551ebdbe-8d46-4286-9969-904aeef31abc"
//         }
//     ],
//     "wasmCompressionMode": false,
//     "packages": {
//         "wechatgame": {
//             "orientation": "portrait",
//             "appid": "wx1e28aee088f1d4c2",
//             "buildOpenDataContextTemplate": true,
//             "separateEngine": false,
//             "highPerformanceMode": false,
//             "__version__": "1.0.4"
//         },
//         "cocos-service": {
//             "configID": "97c588",
//             "services": [ ],
//             "__version__": "3.0.8"
//         },
//         "buildversion": {
//             "obsfatorCheckbox": true,
//             "encriptEnable": true,
//             "encriptKey": "",
//             "encriptSign": "",
//             "__version__": "1.0.0"
//         }
//     },
//     "__version__": "1.3.9",
//     "logDest": "project://temp/builder/log/wechatgame2025-3-11 20-49.log"
// }
