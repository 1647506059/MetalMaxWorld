"use strict";
const nodeTree = require('./core/node-tree');
const uiTemplate = require('./core/ui-template');
const API = require('./editor2DApi');

async function exportUI(assetInfo) {
    if (assetInfo.type !== 'cc.Prefab') {
        API.Editor2D.error('Please select a UI prefab!');
        return;
    }
    try {
        uiTemplate.autoBundle(assetInfo);
        await uiTemplate.dealPrefab(assetInfo);
        await nodeTree.dealPrefab(assetInfo);
        await Editor.Message.request('asset-db', 'refresh-asset', 'db://assets/scripts');
    } catch (error) {
        API.Editor2D.error(error);
    }
}

exports.methods = {
    async uitemplate() {
        const selection = API.Editor2D.Selection.curSelection('asset');
        if (!selection.length) return API.Editor2D.log('Please select a UI prefab!');
        await exportUI(await API.Editor2D.assetdb.assetInfoByUuid(selection[0]));
    },
};
exports.onAssetMenu = assetInfo => [{ label: 'export-ui', click: () => exportUI(assetInfo) }];
