'use strict';

const fs = require('fire-fs');
const path = require('fire-path');
const API = require('../editor2DApi')

const configUtil = require('./config-util');
const nodeTree = require('./node-tree');

const projectPath = Editor.Project.path;
const adb = API.Editor2D.assetdb;

var outputRelativePath;
var outputFullPath;
var scriptTemplate;
var scriptTemplateMgr;

// 首字母大写
var firstCharUpper = function (str) {
    str = str.substring(0, 1).toUpperCase() + str.substring(1);
    return str;
}

/**
 * 输入：db://assets/resources/prefab/Fight/FightSetting.prefab
 * 输出：Fight/FightSetting
 */
var getPrefabPath = function (url) {
    let prefabStr = 'prefab/'
    let prefabSuffix = '.prefab';
    let start = url.indexOf(prefabStr) + prefabStr.length;
    let end = url.indexOf(prefabSuffix);
    return url.substring(start, end);
}

var getAutoUIName = function (url) {
    return 'I' + path.basenameNoExt(url);
}

module.exports = {
    init() {
        return new Promise(function (resolve) {
            if (outputFullPath) {
                resolve();
                return;
            }
            configUtil.initCfg((data) => {
                outputRelativePath = data.uiOutputPath;
                outputFullPath = path.join(projectPath, outputRelativePath);
                resolve();
            });
            let templatePath = path.join(__dirname, 'ui-template.txt');//API.Editor2D.url('extensions/test/core/ui-template.txt');
            scriptTemplate = fs.readFileSync(templatePath, 'utf8') + "";
        })
    },

    dealFolder(assetInfo) {
        let url = assetInfo.url;
        if (!fs.existsSync(outputFullPath)) {
            fs.mkdirsSync(outputFullPath);
        }
        let moduleName = path.basenameNoExt(url);
        let moduleFolder = path.join(outputFullPath, moduleName);
        if (!fs.existsSync(moduleFolder)) {
            fs.mkdirsSync(moduleFolder);
        }
    },

    autoBundle(assetInfo) {
        let shortUrl = assetInfo.url.replace('db://', '');
        let filePath = path.join(Editor.Project.path, shortUrl)
        const directoryPath = path.dirname(filePath);
        filePath = directoryPath + ".meta"

        API.Editor2D.warn("filePath:", filePath);

        let str = fs.readFileSync(filePath, 'utf8');
        let data = JSON.parse(str)
        if (data && data.userData && data.userData.isBundle) {
            let bundlePath = path.join(Editor.Project.path, `/assets/scripts/auto/Bundle.ts`)
            let str = fs.readFileSync(bundlePath, 'utf8')
            if (!str) {
                str = 'export const Bundle = {\n};\n'
            }
            const directoryName = path.basename(directoryPath);
            let bundleName = data.userData.bundleName ? data.userData.bundleName : directoryName
            str = nodeTree.addAfter(str, `${bundleName.toUpperCase()}: "${bundleName}",`, `    ${bundleName.toUpperCase()}: "${bundleName}",`, "export const Bundle = {")
            fs.writeFileSync(bundlePath, str);
        }
    },

    async dealPrefab(assetInfo) {
        await this.init();

        let url = assetInfo.url;
        if (!fs.existsSync(outputFullPath)) {
            fs.mkdirsSync(outputFullPath);
        }

        let templatePath = path.join(__dirname, './ui-template.txt');
        scriptTemplate = fs.readFileSync(templatePath, 'utf8') + "";

        //获取文件夹名称
        let moduleName = path.basenameNoExt(path.dirname(url));

        //创建对应父文件夹
        let moduleFolder = path.join(outputFullPath, moduleName);
        if (!fs.existsSync(moduleFolder)) {
            fs.mkdirsSync(moduleFolder);
        }

        //生成对应的ts文件
        let uiName = firstCharUpper(path.basenameNoExt(url));
        let exportUIPath = `db://assets/scripts/module/${moduleName}/${uiName}.ts`;
        let prefabPath = '';
        if (assetInfo.type === 'cc.Prefab') {
            prefabPath = `${moduleName}/${uiName}`
        }

        let autoUIName = getAutoUIName(url);

        scriptTemplate = scriptTemplate.replace(/_AUTOUI/g, autoUIName);
        scriptTemplate = scriptTemplate.replace(/_MODULE/g, moduleName);
        scriptTemplate = scriptTemplate.replace(/_PREFABPATH/g, prefabPath);
        scriptTemplate = scriptTemplate.replace(/_UINAME/g, uiName);

        // scriptTemplateMgr = scriptTemplateMgr.replace(/_UINAME/g, `${uiName}Mgr`);

        let exists = await adb.existsByUrl(exportUIPath);
        if (exists) {
            API.Editor2D.log(`文件${exportUIPath}已存在`);
        } else {
            API.Editor2D.log(`导出${exportUIPath}`);
            await adb.create(exportUIPath, scriptTemplate);
            // adb.create(exportUIPathMgr, scriptTemplateMgr);
        }
    }
}