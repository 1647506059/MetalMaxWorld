'use strict';

const fs = require('fire-fs');
const path = require('fire-path');
const API = require('../editor2DApi')

const configUtil = require('./config-util');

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
    return 'Auto' + path.basenameNoExt(url);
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
            let templatePath = path.join(projectPath, 'extensions/ui-editor/core/ui-template.txt');//API.Editor2D.url('extensions/test/core/ui-template.txt');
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
        // let exportUIPathMgr = `db://assets/scripts/module/${moduleName}/${uiName}Mgr.ts`;
        let prefabPath = '';
        // console.error("[assetInfo] type:",assetInfo.type);
        if (assetInfo.type === 'cc.Prefab') {
            prefabPath = `${moduleName}/${uiName}`//getPrefabPath(url);
        }

        let autoUIName = getAutoUIName(url);

        scriptTemplate = scriptTemplate.replace(/_AUTOUI/g, autoUIName);
        scriptTemplate = scriptTemplate.replace(/_MODULE/g, moduleName);
        scriptTemplate = scriptTemplate.replace(/_PREFABPATH/g, prefabPath);
        scriptTemplate = scriptTemplate.replace(/_UINAME/g, uiName);

        // scriptTemplateMgr = scriptTemplateMgr.replace(/_UINAME/g, `${uiName}Mgr`);

        let exists = JSON.stringify(await adb.existsByUrl(exportUIPath));

        if (exists && exists !== "null") {
            API.Editor2D.warn(`文件${exportUIPath}已存在`);
            // API.Editor2D.warn(`文件${exportUIPathMgr}已存在`);
        } else {
            adb.create(exportUIPath, scriptTemplate);
            // adb.create(exportUIPathMgr, scriptTemplateMgr);
        }
    }
}