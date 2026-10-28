'use strict';
const fs = require('fs');
var path = require('path');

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
    return ext === ".prefab";
}

/** 判断字符串是否包含中文 */
function hasChinese(s) {
    return /[\u4e00-\u9fff]/.test(s);
}

async function gench() {
    let filename = "ch.json";
    let chtexts = {};
    var files = walk(path.join(Editor.Project.path, "assets"));
    for (let i = 0; i < files.length; i++) {
        if (!isCheckFile(files[i])) continue;
        let str;
        try {
            str = fs.readFileSync(files[i], 'utf8');
        } catch (e) {
            continue;
        }
        let arr;
        try {
            arr = JSON.parse(str);
        } catch (e) {
            continue;
        }
        if (!Array.isArray(arr)) continue;
        for (let j = 0; j < arr.length; j++) {
            const data = arr[j];
            if (!data) continue;
            var text = null;
            // 兼容旧版：i18n_string
            if (data.i18n_string && data._enabled !== false) {
                text = data.i18n_string;
            }
            // Cocos Creator 3.x: Label 组件 __type__ === "cc.Label"，文本在 _string
            else if (data.__type__ === "cc.Label" && data._enabled !== false) {
                text = data._string;
            }
            if (typeof text === "string" && text.trim() !== "" && hasChinese(text)) {
                chtexts[text] = text;
            }
        }
    }
    let cnpath = path.join(Editor.Project.path, 'assets', 'resources', 'i18n', 'label', filename);
    let existingStr = '{}';
    try {
        existingStr = fs.readFileSync(cnpath, 'utf8');
    } catch (e) {
        // 文件不存在时用空对象
    }
    let chs = {};
    try {
        chs = JSON.parse(existingStr);
    } catch (e) {
        chs = {};
    }
    for (const k in chtexts) {
        chs[k] = chtexts[k]
    }
    let data = JSON.stringify(chs, null, 4);
    fs.writeFileSync(cnpath, data);
    Editor.Message.request('asset-db', 'refresh-asset', "db://assets/resources/i18n/label/" + filename);
    return Object.keys(chtexts).length;
    // Editor.assetdb.refresh("db://assets/resources/i18n/label/" + filename, function (err, results) { });
    // Editor.info("refresh font:", "db://assets/resources/i18n/label/" + filename);
}
exports.methods = {
    async gench() {
        try {
            var count = await gench();
            if (typeof Editor.log === 'function') {
                Editor.log('GenCh: 已提取 ' + count + ' 条 Label 中文到 assets/resources/i18n/label/ch.json');
            }
        } catch (err) {
            if (typeof Editor.log === 'function') {
                Editor.log('GenCh 执行失败: ' + (err && err.message ? err.message : String(err)), 'error');
            }
            console.error('GenCh:', err);
        }
    }
};

exports.onAssetMenu = function (assetInfo) {
    return [
        {
            label: 'gench:F3',
            click() {
                console.log("gench");
                gench();
            },
        },
    ];
};