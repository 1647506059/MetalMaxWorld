import { readFileSync } from 'fs-extra';
import { join } from 'path';
import { createApp, App } from 'vue';
const panelDataMap = new WeakMap<any, App>();

enum EAstcType {
    PNG = 'png',
    JPG = 'jpg',
}

enum EAssetType {
    IMAGE = 'image',
    SPRITE_FRAME = 'sprite-frame',
    TEXTURE = 'texture',
}

/**资源后缀映射 */
const EAssetExtMap = {
    [EAssetType.IMAGE]: '',
    [EAssetType.SPRITE_FRAME]: '/spriteFrame',
    [EAssetType.TEXTURE]: '/texture',
}

function setData(app: any, data: any) {
    app.config.globalProperties.$data = data;
}
/**
 * @zh 如果希望兼容 3.3 之前的版本可以使用下方的代码
 * @en You can add the code below if you want compatibility with versions prior to 3.3
 */
// Editor.Panel.define = Editor.Panel.define || function(options: any) { return options }
module.exports = Editor.Panel.define({
    listeners: {
        show() { console.log('show'); },
        hide() { console.log('hide'); },
    },
    template: readFileSync(join(__dirname, '../../../static/template/default/index.html'), 'utf-8'),
    style: readFileSync(join(__dirname, '../../../static/style/default/index.css'), 'utf-8'),
    $: {
        app: '#app',
        text: '#text',
    },
    methods: {
        hello() {
            if (this.$.text) {
                this.$.text.innerHTML = 'hello';
                console.log('[cocos-panel-html.default]: hello');
            }
        },
    },
    ready() {
        console.log('__dirname:', __dirname);
        let astcs = getTextureCompressConfigList();
        console.log("astcs:", astcs);
        if (this.$.app) {
            const app = createApp({});
            (window as any)["app"] = app;

            app.config.compilerOptions.isCustomElement = (tag) => tag.startsWith('ui-');
            app.component('MyCounter', {
                template: readFileSync(join(__dirname, '../../../static/template/vue/counter.html'), 'utf-8'),
                data() {
                    return {
                        astcs: astcs || [],
                        astcId: "",
                        folderPath: "",
                        astcType: 'pac',
                        filterAtlas: true
                    };
                }, methods: {


                    onFileFolder(value: string) {
                        (this as any).folderPath = value;
                    },
                    onAstcId(value: string) {
                        (this as any).astcId = value;
                    },
                    onAstcType(value: string) {
                        (this as any).astcType = value;
                    },
                    onFilterAtlas(value: boolean) {
                        (this as any).filterAtlas = value;
                    },
                    onSubAstc() {
                        let self: any = this;
                        console.log('onSubAstc', self.folderPath, self.astcId, self.astcType, self.filterAtlas);

                        let list = self.folderPath.split(":");
                        let path = `db:${list[1]}`
                        astcURL(path, true, self.astcId, self.astcType, self.filterAtlas);
                    },

                    onSubAstcClear() {
                        let self: any = this;
                        console.log('onSubAstcClear', self.folderPath, self.astcId, self.astcType, self.filterAtlas);

                        let list = self.folderPath.split(":");
                        let path = `db:${list[1]}`
                        astcURL(path, false, self.astcId, self.astcType, self.filterAtlas);
                    }
                },
            });
            app.mount(this.$.app);
            panelDataMap.set(this, app);

        }
    },
    beforeClose() { },
    close() {
        const app = panelDataMap.get(this);
        if (app) {
            app.unmount();
        }
    },
});

function getTextureCompressConfigList() {
    let path = join(__dirname, '../../../../../settings/v2/packages/builder.json')
    let json = readFileSync(path, 'utf-8')
    let info = JSON.parse(json)
    let userPreset = info.textureCompressConfig?.userPreset;
    if (!userPreset) {
        return [];
    }
    let list = Object.keys(userPreset).map(key => {
        let item = userPreset[key];
        if (item) {
            return {
                id: key,
                name: item.name,
            }
        } else {
            console.error("item is null");
            return null;
        }
    }).filter(item => !!item);
    return list;
}




async function queryUrlByUuid(uuid: string) {
    return await Editor.Message.request('asset-db', 'query-path', uuid);
}
async function queryAssets(url: string, importer: string, ccType?: string) {
    return await Editor.Message.request('asset-db', 'query-assets', { pattern: url, importer, ccType });
}

async function queryMetaInfoByUuid(uuid: string) {
    return await Editor.Message.request('asset-db', 'query-asset-meta', uuid);
}
async function saveMeta(uuid: string, content: string) {
    return await Editor.Message.request('asset-db', 'save-asset-meta', uuid, content);
}

async function setAstc(uuid: string, ext: string, url: string, use: boolean, presetId?: string) {
    let extUrl = getUrlExt(url)
    if (extUrl !== ext) {
        return
    }
    let meta: any = await queryMetaInfoByUuid(uuid);
    if (!meta) {
        console.error("setAstc:meta is null");
        return;
    }
    let json = meta;
    if (!json) {
        console.error("setAstc:json is null");
        return;
    }
    if (json.userData) {
        if (use) {
            json.userData.compressSettings = {
                useCompressTexture: true,
                presetId,
            }
        } else {
            delete json.userData.compressSettings;
        }
        await saveMeta(uuid, JSON.stringify(json));
    } else {
        console.error("setAstc:userData is null");

    }
}

function getUrlExt(url: string) {
    let arr = url.split("/");
    let name = arr[arr.length - 1];
    let names = name.split(".");
    return names[names.length - 1];
}
async function astcURL(url: string, use: boolean, presetId: string, astcType: EAstcType, filterAtlas: boolean = true) {
    console.log("url:", url);
    let list = await queryAssets(`${url}/**\/*`, 'auto-atlas');
    for (let i = 0; i < list.length; i++) {
        let asset = list[i];
        await setAstc(asset.uuid, astcType, asset.url, use, presetId);
    }
    let paths = list.map(item => {
        var arr = item.url.split("/");
        arr.length = arr.length - 1;
        return arr.join("/")
    });

    let assetType = EAssetType.IMAGE;
    let assetExt = EAssetExtMap[assetType];
    let imageAssets = await queryAssets(`${url}/**\/*`, assetType);
    if (paths.length && filterAtlas) {
        //过滤掉有自动图集资源纹理资源
        imageAssets = imageAssets.filter(item => !paths.find(it => item.url.includes(it)));
    }
    console.log("imageAssets:", imageAssets.length);
    for (let i = 0; i < imageAssets.length; i++) {
        let asset = imageAssets[i];
        console.log("path:", asset.path);
        await setAstc(asset.uuid, astcType, asset.url.substring(0, asset.url.length - assetExt.length), use, presetId);
    }
    console.log("修改完成");
    return true;
}