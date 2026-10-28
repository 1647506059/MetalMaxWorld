import { BuildPlugin } from '../@types';

export const load: BuildPlugin.load = function () {
    console.debug(`${PACKAGE_NAME} load`);
};

export const unload: BuildPlugin.load = function () {
    console.debug(`${PACKAGE_NAME} unload`);
};

const PACKAGE_NAME = 'buildversion';

const complexTestItems = {
    number: {
        label: `i18n:${PACKAGE_NAME}.options.complexTestNumber`,
        description: `i18n:${PACKAGE_NAME}.options.complexTestNumber`,
        default: 80,
        render: {
            ui: 'ui-num-input',
            attributes: {
                step: 1,
                min: 0,
            },
        },
    },
    string: {
        label: `i18n:${PACKAGE_NAME}.options.complexTestString`,
        description: `i18n:${PACKAGE_NAME}.options.complexTestString`,
        default: 'cocos',
        render: {
            ui: 'ui-input',
            attributes: {
                placeholder: `i18n:${PACKAGE_NAME}.options.enterCocos`,
            },
        },
        verifyRules: ['ruleTest'],
    },
    boolean: {
        label: `i18n:${PACKAGE_NAME}.options.complexTestBoolean`,
        description: `i18n:${PACKAGE_NAME}.options.complexTestBoolean`,
        default: true,
        render: {
            ui: 'ui-checkbox',
        },
    },
};

export const configs: BuildPlugin.Configs = {
    '*': {
        hooks: './hooks',
        options: {
            obsfatorCheckbox: {
                label: 'obsfatorCheckbox',
                description: '轻度混淆代码',
                default: false,
                render: {
                    ui: 'ui-checkbox',
                },
            },
            encriptEnable: {
                label: '资源加密',
                description: '资源加密',
                default: false,
                render: {
                    ui: 'ui-checkbox',
                },
            },
            encriptKey: {
                label: 'web资源加密密码',
                description: 'web资源加密密码',
                default: "",
                render: {
                    ui: 'ui-input',
                    attributes: {
                        placeholder: `mmhy`,
                    },
                },
            },
            encriptSign: {
                label: 'web资源加密签名',
                description: 'web资源加密签名',
                default: "",
                render: {
                    ui: 'ui-input',
                    attributes: {
                        placeholder: `mmhy`,
                    },
                },
            },
        },
    },
};

export const assetHandlers: BuildPlugin.AssetHandlers = './asset-handlers';
