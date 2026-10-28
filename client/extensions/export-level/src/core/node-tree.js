'use strict';

const fs = require('fire-fs');
const path = require('fire-path');
const util = require('util');

const configUtil = require('./config-util');
const API = require('../editor2DApi')

const projectPath = Editor.Project.path;
const adb = API.Editor2D.assetdb;

var outputFullPath;

var codeNodeInit = '%s: %s;';
var codeAssign = 'this.%s = this.%s.getChildByName("%s");';
var codeAssign2 = 'this.%s = %s.getChildByName("%s");';

var codeBody =
    `
import { Node } from "cc"
interface %s {
%s
}
`

// 首字母大写
var firstCharUpper = function (str) {
    str = str.substring(0, 1).toUpperCase() + str.substring(1);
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

function findLastAtLine(text, searchString) {
    const lines = text.split('\n');
    let line = -1;
    for (let i = 0; i < lines.length; i++) {
        if (lines[i].includes(searchString)) {
            line = i + 1;
        }
    }
    return line;
}

function findEnumEnd(text, searchString) {
    const lines = text.split('\n');
    let isFind = false;
    for (let i = 0; i < lines.length; i++) {
        if (lines[i].includes(searchString)) {
            isFind = true;
        }
        if (isFind && lines[i].includes("}")) {
            return i;
        }
    }
    return -1;
}

function addAfter(str, keyCode, autoCode, atCode) {
    let line = findLine(str, keyCode);
    if (line == -1) {
        line = findLastAtLine(str, atCode);
        str = insertStringAtLine(str, line + 1, autoCode);
    }
    return str;
}

function insertToObject(str, keyCode, autoCode, atCode) {
    let line = findLine(str, keyCode);
    if (line == -1) {
        line = findEnumEnd(str, atCode);
        str = insertStringAtLine(str, line + 1, autoCode);
    }
    return str;
}

function addBefore(str, keyCode, autoCode, atCode) {
    let line = findLine(str, keyCode);
    if (line == -1) {
        line = findLastAtLine(str, atCode);
        str = insertStringAtLine(str, line - 1, autoCode);
    }
    return str;
}

function insertStringAtLine(text, lineNumber, insertString) {
    const lines = text.split('\n');
    if (lineNumber <= 0 || lineNumber > lines.length) {
        console.warn("插入失败")
        return text;
    }
    lines.splice(lineNumber - 1, 0, insertString);
    return lines.join('\n');
}

function toEnumName(str) {
    let name = "";
    let isSeper = false;
    for (let i = 0; i < str.length - 1; i++) {
        const unicode = str[i + 1].charCodeAt(0);
        name += str[i].toUpperCase();
        if (unicode >= 65 && unicode <= 90) {
            if (!isSeper) {
                name += "_";
                isSeper = true;
            }
        } else {
            isSeper = false;
        }
    }
    name += str[str.length - 1].toUpperCase();
    return name;
}

var getWarnMsg = function (warnStr) {
    return {
        type: 'warning',
        buttons: ['OK'],
        titile: 'warning',
        message: warnStr,
        defaultId: 0,
        noLink: true
    };
}

/**获取控件真正的名字：现在的控件名后缀有特定功能，去掉后缀才是控件真正名字 */
var getRealName = function (name) {
    let index = name.indexOf('__');
    if (index == -1) {
        return name;
    }
    name = name.substr(0, index);
    return name;
}

var getAutoUIName = function (url) {
    return 'I' + path.basenameNoExt(url);
}

module.exports = {
    init() {
        configUtil.initCfg((data) => {
        });
    },

    initPath() {
        return new Promise(function (resolve, reject) {
            if (outputFullPath) {
                resolve();
                return;
            }
            configUtil.initCfg((data) => {
                resolve();
            });
        })
    },


    dealAutoCode(moduleName, uiName, nameList, listItems, itUiName) {
        let exportUIPath = path.join(Editor.Project.path, `/assets/scripts/module/${moduleName}/${uiName}.ts`);
        let str = fs.readFileSync(exportUIPath, 'utf8');
        for (let k in nameList) {
            let name = k;
            let pre = name.substr(0, 3)
            if (pre == "btn") {
                let nodeName = name.substr(3, name.length);
                str = addAfter(str, "this.addClick(this.ui." + name + ", this.on" + nodeName + ", this);", "        this.addClick(this.ui." + name + ", this.on" + nodeName + ", this);", "initButton() {");
                str = addBefore(str, `on${nodeName}()`, `\n    on${nodeName}() {\n\n    }`, "onClose() {");
            }
        }

        for (let k in listItems) {
            let name = k;
            let interfaceName = `${itUiName}${firstCharUpper(k)}Item`
            let autoInterfaceName = `        let childItems = item["_childItems"] as ${interfaceName};`;
            str = addAfter(str, `import { ${interfaceName}`, `import { ${interfaceName} } from "../../../../ui.d.ts/${itUiName}";`, "import ");
            str = addAfter(str, `import List from "../../utils/List";`, `import List from "../../utils/List";`, "import ");
            str = addBefore(str, `_${name}: List;`, `    _${name}: List;`, "onCreate() {");
            str = addAfter(str, `this._${name} = this.ui.${name}.getComponent(List);`, `        this._${name} = this.ui.${name}.getComponent(List);\n        this._${name}.renderEvent = this.onRender${name}Item.bind(this);`, "onCreate() {");
            str = addBefore(str, `onRender${name}Item(item:`, `\n    onRender${name}Item(item: Node, index: number) {\n${autoInterfaceName}\n\n    }`, "onClose() {");
        }

        fs.writeFileSync(exportUIPath, str);

        let exportUIDefinePath = path.join(Editor.Project.path, `/assets/scripts/const/UIDefine.ts`);
        let enumName = toEnumName(uiName);
        str = fs.readFileSync(exportUIDefinePath, 'utf8');
        str = insertToObject(str, enumName, `    ${enumName},`, "export enum UI {");
        fs.writeFileSync(exportUIDefinePath, str);


        let exportUILoadPath = path.join(Editor.Project.path, `/assets/scripts/load.ts`);
        str = fs.readFileSync(exportUILoadPath, 'utf8');
        str = addAfter(str, `import ${uiName} from "./module/${moduleName}/${uiName}";`, `import ${uiName} from "./module/${moduleName}/${uiName}";`, "import ViewMgr from \"./manager/ViewMgr\";");

        let firstChar = uiName.substring(0, 1);
        if (firstChar == "D") {
            str = insertToObject(str, `[UI.${enumName}]: [${uiName}`, `            [UI.${enumName}]: [${uiName}],`, "ViewMgr.inst.UIConfig = {");
        } else if (firstChar == "V") {
            str = insertToObject(str, `[UI.${enumName}]: [${uiName}`, `            [UI.${enumName}]: [${uiName}, ViewType.VIEW],`, "ViewMgr.inst.UIConfig = {");
        }
        fs.writeFileSync(exportUILoadPath, str);

    },

    async dealPrefab(assetInfo) {
        await this.initPath();
        if (outputFullPath && !fs.existsSync(outputFullPath)) {
            fs.mkdirsSync(outputFullPath);
        }

        let url = assetInfo.url;

        //获取文件夹名称
        let moduleName = path.basenameNoExt(path.dirname(url));
        let sriptUIName = firstCharUpper(path.basenameNoExt(url));

        //生成对应的ts文件
        let uiName = getAutoUIName(url);
        // let exportUIPath = `db://ui.d.ts/${uiName}.ts`;
        let exportUIPath = path.join(Editor.Project.path, `/ui.d.ts/${uiName}.d.ts`);
        // let exportUIPath = `db://${outputRelativePath}/${uiName}.ts`;

        let nameList = {};
        let sameNameList = [];

        let nodeInitStr = '';
        let assignStr = '';

        let json = fs.readJsonSync(assetInfo.file);
        let baseNode = json[0];
        let rootNode = json[1];
        let rootType = rootNode['__type__'];
        let rootName = rootNode['_name'];

        let isScene = baseNode['__type__'] == 'cc.SceneAsset';
        if (isScene) {
            let children = rootNode['_children'];
            if (!children || children.length == 0) {
                Editor.Dialog.messageBox(getWarnMsg('这是一个空的场景'));
                return;
            }
            assignStr += `\t\tlet parent = this.node.getParent();\n`;
        } else {
            // nodeInitStr += '\t' + util.format(codeNodeInit, rootName, rootType) + '\n';
            assignStr += `\t\tthis.${rootName} = this.node\n`;
        }

        let isBindPrefab = async function (root, childID) {
            let childNode = root[childID + 1];
            let uuid = childNode.asset.__uuid__;
            // console.error("[uuid]:", uuid);
            let prefabAssetInfo = await API.Editor2D.assetdb.assetInfoByUuid(uuid);
            let prefabPath = prefabAssetInfo.path.split("//")[1];
            prefabPath = path.join(projectPath, prefabPath) + ".prefab";
            let prefabJson = fs.readJsonSync(prefabPath);
            let prefabRoot = prefabJson[1];
            console.error("[prefabJson]:", prefabJson);
            outputFunc(prefabJson, prefabRoot, isScene);
        }

        let listItems = {};
        let isBindPrefabItem = async function (root, childID, listname) {
            let childNode = root[childID + 1];
            let uuid = childNode.asset.__uuid__;
            // console.error("[uuid]:", uuid);
            let prefabAssetInfo = await API.Editor2D.assetdb.assetInfoByUuid(uuid);
            let prefabPath = prefabAssetInfo.path.split("//")[1];
            prefabPath = path.join(projectPath, prefabPath) + ".prefab";
            let prefabJson = fs.readJsonSync(prefabPath);
            let prefabRoot = prefabJson[1];
            // console.error("[prefabJson]:", prefabJson);
            checkListItem(prefabJson, prefabRoot, listname);
        }

        let checkListItem = async function (root, item, listname) {
            // listItems[listname] = {}
            var name = item['_name'];
            if (!name) {
                console.error("name is null");
                return;
            }
            if (name[0] == "_") {
                return;
            }
            if (!listItems[listname]) {
                listItems[listname] = {}
            }
            listItems[listname][name] = true;
            let children = item['_children'];
            if (!children || children == []) return;
            for (const childInfo in children) {
                if (children.hasOwnProperty(childInfo)) {
                    const element = children[childInfo];
                    let childID = element['__id__'];
                    let childNode = root[childID];
                    if (childNode['_name']) {
                        await checkListItem(root, childNode, listname);
                    } else {
                        console.warn("有关联预制");
                    }
                }
            }
        }

        let isListTmpItem = async function (root, nodeInfo, listname) {
            var name = nodeInfo['_name'];
            if (!name) {
                console.error("name is null");
                return;
            }
            // let pre = name.substr(0, 4)
            // if (name != rootName && pre == "list") {
            //     isListTmpItem(root, nodeInfo, name);
            // }
            let children = nodeInfo['_children'];
            if (!children || children == []) return;
            for (const childInfo in children) {
                if (children.hasOwnProperty(childInfo)) {
                    const element = children[childInfo];
                    let childID = element['__id__'];
                    let childNode = root[childID];
                    if (childNode['_name']) {
                        if (childNode['_name'] == "item") {
                            await checkListItem(root, childNode, listname);
                        } else {
                            await isListTmpItem(root, childNode, listname);
                        }
                    } else {
                        console.warn("有关联预制");
                        await isBindPrefabItem(root, childID, listname);
                        return;
                    }
                }
            }
        }

        let outputFunc;
        outputFunc = async function (root, nodeInfo, isScene) {
            var name = nodeInfo['_name'];
            if (!name) {
                return;
            }
            if (name[0] == "_") {
                return;
            }
            let type = nodeInfo['__type__'];
            let parent = nodeInfo['_parent'];
            let parentId = parent ? parent['__id__'] : null;
            let parentName = 'node';
            let formatCodeAssign = codeAssign;
            if (parentId) {
                let parentInfo = root[parentId];
                parentName = parentInfo['_name'];
                if (isScene && parentName == undefined) {
                    parentName = 'parent';
                    formatCodeAssign = codeAssign2;
                }
            }

            if (name != rootName && name.indexOf(' ') == -1) {
                //同名控件检查
                if (nameList[name] == undefined) {
                    nameList[name] = true;

                    let realName = getRealName(name);
                    let parentRealName = getRealName(parentName);
                    nodeInitStr += '\t' + util.format(codeNodeInit, realName, type.substr(3, type.length)) + '\n';
                    assignStr += '\t\t' + util.format(formatCodeAssign, realName, parentRealName, name) + '\n';
                } else {
                    if (!sameNameList.hasOwnProperty(name)) {
                        sameNameList.push(name);
                    }
                }
            }

            let pre = name.substr(0, 4)
            if (pre == "list") {
                //处理list item的interface
                await isListTmpItem(root, nodeInfo, name);
            }

            let children = nodeInfo['_children'];
            if (!children || children == []) return;
            if (name.indexOf("adBtn") > -1) {
                console.error("[children]:", children);
            }
            for (const childInfo in children) {
                if (children.hasOwnProperty(childInfo)) {
                    const element = children[childInfo];
                    let childID = element['__id__'];
                    // console.warn("[childID]:", childID);
                    let childNode = root[childID];
                    if (childNode['_name']) {
                        await outputFunc(root, childNode, isScene);
                    } else {
                        // await isBindPrefab(root, childID);
                        console.warn("有关联预制");
                        await outputFunc(root, childNode, isScene);
                    }
                }
            }
        }

        await outputFunc(json, rootNode, isScene);

        if (sameNameList.length > 0) {
            let warn = sameNameList.join('\n');
            API.Editor2D.error('warn ::' + warn);
            API.Editor2D.error(`输出中有控件命名重复: \n${warn}\n请修改`);
            return;
        }

        let exportCode = util.format(codeBody, uiName, nodeInitStr);
        let str = "";
        for (let k in listItems) {
            let props = listItems[k];
            let name = uiName + firstCharUpper(k) + "Item";
            str += `\ninterface ${name} {\n`;
            for (let kk in props) {
                str += `	${kk}: Node;\n`;
            }
            str += `}\n`;
        }
        exportCode += str;
        fs.writeFileSync(exportUIPath, exportCode);
        let self = this;
        setTimeout(function () {
            self.dealAutoCode(moduleName, sriptUIName, nameList, listItems, uiName);
        }, 100);

    }
}