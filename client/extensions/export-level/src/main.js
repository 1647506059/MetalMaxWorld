"use strict";

const nodeTree = require('./core/node-tree');
const uiTemplate = require('./core/ui-template');
const API = require('./editor2DApi');

exports.methods = {
    async uitemplate() {
        let currentSelection = API.Editor2D.Selection.curSelection('asset');
        if (currentSelection.length <= 0) {
            API.Editor2D.log("Please select a UI prefab!");
            return;
        }
        let selectionUUid = currentSelection[0];
        API.Editor2D.log("selectionUUid:", selectionUUid);
        let assetInfo = await API.Editor2D.assetdb.assetInfoByUuid(selectionUUid);
        let assetType = assetInfo.type;
        if (assetType === 'cc.Prefab') {
            nodeTree.dealPrefab(assetInfo);
            uiTemplate.dealPrefab(assetInfo);
        } else {
            API.Editor2D.error("Please select a UI prefab!");
        }
    },
};

exports.onAssetMenu = function (assetInfo) {
    return [
        {
            label: 'export-level',
            click() {
                let assetType = assetInfo.type;
                API.Editor2D.info("assetType", assetType);
                if (assetType === 'cc.Prefab') {
                    nodeTree.dealPrefab(assetInfo);
                } else {
                    API.Editor2D.error("Please select a UI prefab!");
                }
            },
        },
    ];
};