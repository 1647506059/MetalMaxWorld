"use strict";
const fs = require('fire-fs');
const path = require('fire-path');
const os = require("os")
const { dialog } = require('electron');
var Fontmin = require('fontmin');
const API = require('./editor2DApi');


function unique(str) {
    let newStr = "";
    for (let i = 0; i < str.length; i++) {
        if (newStr.indexOf(str[i]) === -1) {
            newStr += str[i];
        }
    }
    return newStr;
}

var walk = function (dir) {
    var results = []
    var list = fs.readdirSync(dir)
    list.forEach(function (file) {
        file = dir + '/' + file
        var stat = fs.statSync(file)
        if (stat && stat.isDirectory()) results = results.concat(walk(file))
        else results.push(file)
    })
    return results
}

function isCheckFile(str) {
    let ext = path.extname(str);
    if (ext == ".ts"
        || ext == ".prefab"
        || ext == ".bin") {
        return true
    }
    return false
}

function isFont(str) {
    let ext = path.extname(str);
    if (ext == ".ttf"
        || ext == ".oft") {
        return true
    }
    return false
}

function getSearchItems(searchPath) {
    const items = [];
    const walkDir = (currentPath) => {
        const files = fs.readdirSync(currentPath);
        files.forEach(fileName => {
            const filePath = path.join(currentPath, fileName);
            const fileStat = fs.statSync(filePath);
            if (fileStat.isFile() && !fileName.endsWith('.meta') && fs.existsSync(filePath + '.meta')) {
                items.push({ name: fileName, path: filePath.substr(searchPath.length + 1) });
            } else if (fileStat.isDirectory()) {
                walkDir(filePath);
            }
        });
    };
    walkDir(searchPath);
    return items;
}

function getPrefabText(arrText) {
    console.log(arrText);
}

async function openFile() {
    return new Promise(function (resolve, reject) {
        dialog.showOpenDialog({
        }).then(result => {
            if (result.canceled) {
                console.log('Dialog was canceled')
                reject();
            } else {
                const file = result.filePaths[0]
                resolve(file);
            }
        }).catch(err => {
            console.log(err)
            reject();
        })
    })
}

const saveFile = function (data) {
    const res = dialog.showSaveDialogSync({
        title: '保存文件',
        buttonLabel: '保存',
    })
    fs.writeFileSync(res, data)
}

exports.methods = {
    async 'export-text'() {
        let files = getSearchItems(path.join(Editor.Project.path, '/assets'));
        let arrText = [];
        for (let i = 0; i < files.length; i++) {
            let filepath = files[i].path;
            let filename = files[i].name;
            let extname = path.extname(filepath);
            if (extname == ".prefab" || extname == ".scene") {
                filepath = path.join(Editor.Project.path, '/assets/' + filepath);
                let nodes = fs.readJsonSync(filepath);
                let key;
                for (let i = 0; i < nodes.length; i++) {
                    const node = nodes[i];
                    if (node.__type__ == "cc.Label" && node._string) {
                        key = filename + "_" + node.node.__id__;
                        arrText.push(key);
                        arrText.push(node._string);
                    }
                }
                if (arrText.length > 0) {
                    getPrefabText(arrText);
                }
            }
        }
        saveFile(JSON.stringify(arrText));
    },
    async 'import-text'() {
        let inputFilePath = await openFile();
        let arr = fs.readJsonSync(inputFilePath);
        if (!arr || arr.length == 0) {
            console.log("input json file please!");
            return;
        }
        let texts = {}
        for (let i = 0; i < arr.length; i++) {
            const key = arr[i];
            const text = arr[i + 1];
            texts[key] = text;
            i++;
        }
        let files = getSearchItems(path.join(Editor.Project.path, '/assets'));
        for (let i = 0; i < files.length; i++) {
            let filepath = files[i].path;
            let filename = files[i].name;
            let extname = path.extname(filepath);
            if (extname == ".prefab" || extname == ".scene") {
                filepath = path.join(Editor.Project.path, '/assets/' + filepath);
                let nodes = fs.readJsonSync(filepath);
                let key;
                for (let i = 0; i < nodes.length; i++) {
                    const node = nodes[i];
                    if (node.__type__ == "cc.Label" && node._string) {
                        key = filename + "_" + node.node.__id__;
                        if (texts[key]) {
                            node._string = texts[key];
                        }
                    }
                }
                fs.writeFileSync(filepath, JSON.stringify(nodes, null, 2));
            }
        }
    },
    async 'cut-font'() {
        var files = walk(path.join(Editor.Project.path, "/assets"));
        let chars = ""
        for (let i = 0; i < files.length; i++) {
            if (!isCheckFile(files[i])) {
                continue;
            }
            let str = fs.readFileSync(files[i], 'utf8');
            const chineseRegex = /[\u4e00-\u9fa5]/g;
            const chineseChars = str.match(chineseRegex);
            if (chineseChars) {
                chars = unique(chars + unique(chineseChars))
            }
        }

        let dir = path.join(Editor.Project.path, '/font');
        var list = fs.readdirSync(dir)
        let results = [];
        list.forEach(function (file) {
            file = dir + '/' + file
            var stat = fs.statSync(file)
            if (stat && !stat.isDirectory() && isFont(file)) {
                results.push(file)
            }
        })

        if (results.length > 0) {
            let filename = path.basename(results[0]);
            var srcPath = results[0];
            chars += "~!@#$%^&*()-_=+[{}]\|;:\'\",<.>/?/*abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ1234567890";
            var text = chars;

            // 文字去重
            var textArr = Array.from(new Set(text.split('')));
            text = textArr.join('');

            // console.log(text);
            // 初始化
            var fontmin = new Fontmin().src(srcPath).use(
                // 字型提取插件
                Fontmin.glyph({
                    text: text // 所需文字
                })
            );
            fontmin.run(function (err, files, stream) {
                if (err) {
                    // 异常捕捉
                    console.error(err);
                }
                let fonturl = path.join(Editor.Project.path, '/assets/assets/font/' + filename);
                fs.writeFileSync(fonturl, files[0].contents);
                console.log("db://assets/assets/font/" + filename)
                API.Editor2D.assetdb.refresh("db://assets/assets/font/" + filename, function (err) {
                    console.log(err);
                });
                console.log("refresh font!!");
            });
        }
    },
};