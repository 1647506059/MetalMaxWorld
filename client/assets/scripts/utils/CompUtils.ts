import { DEBUG } from 'cc/env';
import { color, EditBox, instantiate, isValid, Label, LabelOutline, sp, Layers, Node, ProgressBar, RichText, Size, Sprite, SpriteFrame, tween, UIOpacity, UITransform, v3, Vec2, Widget } from 'cc';
import Log from "./Log";
import { builtinResMgr, Material, Color } from 'cc';

export enum WIDGET_TYPE {
    top,
    bottom,
    right,
    left
}

export enum TRANSFORM_TYPE {
    width,
    height,
    anchorX,
    anchorY,
    size,
    anchor,
}

export enum BtnLayoutName {
    imgVideo = "_imgVideo",
    imgShare = "_imgShare",
    icon = "_icon",
    label = "_label",
}

export default class CompUtils {

    static setTop(node: Node) {
        if (!node || !isValid(node)) {
            return;
        }
        node.setSiblingIndex(node.parent.children.length - 1);
    }

    /**
     * 设置editBox字符
     * @param node 
     * @param string 
     * @returns 
     */
    static setEditBoxString(node: Node, string: string) {
        if (!node || node == null) {
            return;
        }
        let temp = node.getComponent(EditBox);
        if (!temp) {
            console.warn(" EditBox没有组件");
            return;
        }
        temp.string = string || "";
    }

    /**
     * 获取editBox字符
     * @param node 
     * @returns 
     */
    static getEditBoxString(node: Node): string {
        if (!node || node == null) {
            return;
        }
        let temp = node.getComponent(EditBox);
        if (!temp) {
            console.warn(" EditBox没有组件");
            return;
        }
        return temp.string;
    }

    /**
     * 设置widget大小
     * @param node 
     * @param type 
     * @param num 
     * @returns 
     */
    static setWidget(node: Node, type: WIDGET_TYPE, num: number) {
        if (!node || node == null) {
            return;
        }
        let widget = node.getComponent(Widget);
        if (!widget) {
            console.warn("没有组件 Widget");
            return;
        }
        switch (type) {
            case WIDGET_TYPE.top:
                widget.top = num;
                break;
            case WIDGET_TYPE.bottom:
                widget.bottom = num;
                break;
            case WIDGET_TYPE.right:
                widget.right = num;
                break;
            case WIDGET_TYPE.left:
                widget.left = num;
                break;
            default:
                break;
        }
        widget.updateAlignment();
    }

    /**
    * 设置对齐
    * @param node 
    * @param left 
    * @param right 
    * @param top 
    * @param bottom 
    */
    static setWidgetAll(node: Node, left: number = 0, right: number = 0, top: number = 0, bottom: number = 0) {
        let widget = node.getComponent(Widget);
        if (!widget) {
            widget = node.addComponent(Widget);
        }
        widget.isAlignLeft = true;
        widget.left = left;

        widget.isAlignRight = true;
        widget.right = right;

        widget.isAlignTop = true;
        widget.top = top;

        widget.isAlignBottom = true;
        widget.bottom = bottom;
    }

    /**
     * 获取widget大小
     * @param node 
     * @param type 
     * @returns 
     */
    static getWidget(node: Node, type: WIDGET_TYPE) {
        if (!node || node == null) {
            return;
        }
        let widget = node.getComponent(Widget);
        if (!widget) {
            console.warn("没有组件 Widget");
            return;
        }
        switch (type) {
            case WIDGET_TYPE.top:
                return widget.top;
            case WIDGET_TYPE.bottom:
                return widget.bottom;
            case WIDGET_TYPE.right:
                return widget.right;
            case WIDGET_TYPE.left:
                return widget.left;
            default:
                break;
        }
    }

    /**
    * 刷新widget大小
    * @param node 
    * @returns 
    */
    static updateWidget(node: Node) {
        if (!node || node == null) {
            return;
        }
        let widget = node.getComponent(Widget);
        if (!widget) {
            console.warn("没有组件 Widget");
            return;
        }
        widget.updateAlignment();
    }

    /**
     * 设置节点组
     * @param node 
     * @param group 
     * @param deep 深入子节点也更新 默认true
     */
    static setNodeGroup(node: Node, group: Layers.Enum, deep = true) {
        if (!node || !isValid(node)) {
            return;
        }
        node.layer = group;
        if (deep) {
            node.children.forEach(item => {
                this.setNodeGroup(item, group, deep);
            });
        }
    }

    /**
     * 获取sprite range大小 
     * @param node 
     * @returns 
     */
    static getFilledRange(node: Node): number {
        if (!node || node == null) {
            return;
        }
        let temp = node.getComponent(Sprite);
        if (!temp) {
            console.error("没有组件 Sprite");
            return;
        }
        return temp.fillRange;
    }

    /**
     * 设置sprite range大小
     * @param node 
     * @param range 
     * @returns 
     */
    static setFilledRange(node: Node, range: number) {
        if (!node || node == null) {
            return;
        }
        let temp = node.getComponent(Sprite);
        if (!temp) {
            console.error("没有组件 Sprite");
            return;
        }
        if (isValid(temp.spriteFrame)) {
            temp.fillRange = range;
        }
    }

    /**
     * 设置文字
     * @param node 
     * @param value 
     * @returns 
     */
    static setLabel(node: Node, value: string | number) {
        if (!node || node == null) {
            return;
        }
        if (typeof value === 'number') {
            value = value.toString();
        } else if (value == undefined) {
            value = "";
        }
        // 文本和富文本只能二选一
        let richText = node.getComponent(RichText);
        if (richText) {
            richText.string = value.split(/\\n/).join("\n");
        }
        let label = node.getComponent(Label);
        if (label) {
            label.string = value.split(/\\n/).join("\n");
        }
        let labelNode = node.getChildByName("_label");
        if (labelNode) {
            CompUtils.setLabel(labelNode, value);
        }
    }

    /**
     * 设置字体大小
     * @param node 
     * @param size 
     * @returns 
     */
    static setLabFontSize(node: Node, size: number) {
        if (!node || node == null) {
            return;
        }
        let label = node.getComponent(Label);
        if (label) {
            label.fontSize = size;
        }
    }

    /**
     * 获取文字
     * @param node 
     * @returns 
     */
    static getLabel(node: Node): string {
        if (!node || node == null) {
            return;
        }
        let label = node.getComponent(Label);
        if (label) {
            return label.string;
        }
        // 文本和富文本只能二选一
        let richText = node.getComponent(RichText);
        if (richText) {
            return richText.string;
        }
    }

    /**
     * 设置字体颜色
     * @param node 
     * @param colorHex 
     * @returns 
     */
    static setLabColorHex(node: Node, colorHex: string) {
        if (!node || node == null || !colorHex) {
            return;
        }
        let label = node.getComponent(Label);
        if (label) {
            label.color = color().fromHEX(colorHex);
        }
    }

    /**
     * 设置字体颜色
     * @param node 
     * @param color 
     * @returns 
     */
    static setLabColor(node: Node, color: Color) {
        if (!node || node == null || !color) {
            return;
        }
        let label = node.getComponent(Label);
        if (label) {
            label.color = color;
        }
    }

    /**
     * 设置字体描边颜色
     * @param node 
     * @param colorHex 
     * @returns 
     */
    static setOutLineColor(node: Node, colorHex: string) {
        if (!node || node == null || !colorHex) {
            return;
        }
        let outline = node.getComponent(LabelOutline);
        if (outline) {
            outline.color = color().fromHEX(colorHex);
        } else {
            let label = node.getComponent(Label);
            label.enableOutline = true;
            label.outlineColor = color().fromHEX(colorHex);
        }
    }

    /**
     * 设置字体描边宽度
     * @param node 
     * @param width 
     * @returns 
     */
    static setOutLineWidth(node: Node, width: number) {
        if (!node || node == null || !width) {
            return;
        }
        let outline = node.getComponent(LabelOutline);
        if (outline) {
            outline.width = width;
        }
    }

    /**
     * 设置SpriteFrame
     * @param node 
     * @param spriteFrame 
     * @returns 
     */
    static setSpr(node: Node, spriteFrame: SpriteFrame) {
        if (!node || node == null) {
            return;
        }
        let temp = node.getComponent(Sprite);
        if (!temp) {
            Log.error("没有组件 Sprite");
            return;
        }
        temp.spriteFrame = null;
        if (spriteFrame || isValid(spriteFrame)) {
            temp.spriteFrame = spriteFrame;
        }
    }

    /**
     * 设置SpriteFrame
     * @param node 
     * @param spriteFrame 
     * @returns 
     */
    static setSprNil(node: Node) {
        if (!node || node == null) {
            return;
        }
        let temp = node.getComponent(Sprite);
        if (!temp) {
            Log.error("没有组件 Sprite");
            return;
        }
        temp.spriteFrame = null;
    }


    /**
     * 设置图片灰色
     * @param node 
     * @param isGrey 
     * @returns 
     */
    static setSprGrey(node: Node, isGrey: boolean) {
        if (!node || node == null) {
            return;
        }
        let spr = node.getComponent(Sprite);
        if (spr) {
            spr.grayscale = isGrey
        }
        node.children.forEach(child => {
            let imgComp = child.getComponent(Sprite);
            if (imgComp) {
                imgComp.grayscale = isGrey
            }
        })
    }
    /**设置节点灰色 */
    static setNodeGrey(node: Node | Sprite | Label, isGrey: boolean) {
        if (node instanceof Node) {
            node.walk((child) => {
                const spr = child.getComponent(Sprite)
                const lab = child.getComponent(Label)
                spr && this.setNodeGrey(spr, isGrey)
                lab && this.setNodeGrey(lab, isGrey)
            })
        } else if (node instanceof Sprite) {
            node.grayscale = isGrey;
        } else if (node instanceof Label) {
            if (isGrey) {
                const mat = builtinResMgr.get<Material>('ui-sprite-gray-material')
                node.customMaterial = mat
            } else {
                node.customMaterial = null;
            }
        }
        // let spr = node.getComponent(Sprite) || node.getComponent(Label);
        // let mat: Material;
        // if (isGrey) {
        //     builtinResMgr.get("ui-sprite-material");
        //     mat = Material.getBuiltinMaterial('2d-gray-sprite');
        // } else {
        //     mat = Material.getBuiltinMaterial('2d-sprite');
        // }
        // if (spr) {
        //     spr.setMaterial(mat, 0);
        // }
        // if (node.children.length === 0) return;
        // node.children.forEach(child => {
        //     this.setNodeGrey(child, isGrey);
        // })
    }
    /**
     * 设置ProgressBar
     * @param node 
     * @param progress 
     * @returns 
     */
    static setProgress(node: Node, progress: number) {
        if (!node || node == null) {
            return;
        }
        let temp = node.getComponent(ProgressBar);
        if (!temp) {
            console.error("没有组件 ProgressBar");
            return;
        }
        temp.progress = progress;
    }

    /**
     * 设置UITransform
     * @param node 
     * @param type 
     * @param val 
     * @returns 
     */
    static setTransform(node: Node, type: TRANSFORM_TYPE, val: number | Size | Vec2) {
        if (!node || node == null) {
            return;
        }
        let transform = node.getComponent(UITransform);
        if (!transform) {
            transform = node.addComponent(UITransform);
        }
        switch (type) {
            case TRANSFORM_TYPE.width:
                transform.width = val as number;
                break;
            case TRANSFORM_TYPE.height:
                transform.height = val as number;
                break;
            case TRANSFORM_TYPE.anchorX:
                transform.anchorX = val as number;
                break;
            case TRANSFORM_TYPE.anchorY:
                transform.anchorY = val as number;
                break;
            case TRANSFORM_TYPE.size:
                transform.setContentSize(val as Size);
                break;
            case TRANSFORM_TYPE.anchor:
                transform.setAnchorPoint(val as Vec2);
                break;
            default:
                break;
        }
    }

    /**
     * 获取UITransform
     * @param node 
     * @param type 
     * @returns 
     */
    static getTransform(node: Node, type: TRANSFORM_TYPE): any {
        if (!node || node == null) {
            return;
        }
        let transform = node.getComponent(UITransform);
        if (!transform) {
            transform = node.addComponent(UITransform);
        }
        switch (type) {
            case TRANSFORM_TYPE.width:
                return transform.width;
            case TRANSFORM_TYPE.height:
                return transform.height;
            case TRANSFORM_TYPE.anchorX:
                return transform.anchorX;
            case TRANSFORM_TYPE.anchorY:
                return transform.anchorY;
            case TRANSFORM_TYPE.size:
                return transform.contentSize;
            case TRANSFORM_TYPE.anchor:
                return transform.anchorPoint;
            default:
                break;
        }
    }

    /**获取UITransform组件 */
    static getTransformComp(node: Node) {
        if (!node || node == null) {
            return;
        }
        let transform = node.getComponent(UITransform);
        if (!transform) {
            transform = node.addComponent(UITransform);
        }
        return transform;
    }

    /**设置透明度 */
    static setOpacity(node: Node, val: number) {
        if (!node || node == null) {
            return;
        }
        let opacity = node.getComponent(UIOpacity);
        if (!opacity) {
            opacity = node.addComponent(UIOpacity);
        }
        opacity.opacity = val;
    }

    /**
     * 获取透明度
     * @param node 
     * @returns 
     */
    static getOpacity(node: Node) {
        if (!node || node == null) {
            return;
        }
        let opacity = node.getComponent(UIOpacity);
        if (!opacity) {
            opacity = node.addComponent(UIOpacity);
        }
        return opacity.opacity;
    }
    static setScale(node: Node, value: number) {
        if (!node || node == null) {
            return;
        }
        node.setScale(value, value);
    }

    /**
     * 获取UIOpacity组件
     * @param node 
     * @returns 
     */
    static getOpacityComp(node: Node) {
        if (!node || node == null) {
            return;
        }
        let opacity = node.getComponent(UIOpacity);
        if (!opacity) {
            opacity = node.addComponent(UIOpacity);
        }
        return opacity;
    }

    /**设置sp颜色  color为hex （#FFFFFF） */
    static setNodeColor(node: Node, colorHex: string | Color, deep = false, notNode?: Node) {
        if (!node || node == null || !isValid(node)) {
            return;
        }
        if (notNode && node.uuid == notNode.uuid) {
            return;
        }
        let spr = node.getComponent(Sprite);
        if (spr) {
            if (colorHex instanceof Color) {
                spr.color = colorHex;
            } else {
                spr.color = color().fromHEX(colorHex);
            }
        }
        let lab = node.getComponent(Label);
        if (lab) {
            if (colorHex instanceof Color) {
                lab.color = colorHex;
            } else {
                lab.color = color().fromHEX(colorHex);
            }
        }
        let spine = node.getComponent(sp.Skeleton);
        if (spine) {
            if (colorHex instanceof Color) {
                spine.color = colorHex;
            } else {
                spine.color = color().fromHEX(colorHex);
            }
        }
        if (deep) {
            node.children.forEach(item => {
                this.setNodeColor(item, colorHex, deep, notNode);
            })
        }
    }

    /**设置sp颜色  color为hex （#FFFFFF） */
    static setNodeColorHex(node: Node, colorHex: string | Color, deep = false, notNode?: Node) {
        if (!node || node == null || !isValid(node)) {
            return;
        }
        if (notNode && node.uuid == notNode.uuid) {
            return;
        }
        let spr = node.getComponent(Sprite);
        if (spr) {
            if (colorHex instanceof Color) {
                spr.color = colorHex;
            } else {
                spr.color = color().fromHEX(colorHex);
            }
        }
        let lab = node.getComponent(Label);
        if (lab) {
            if (colorHex instanceof Color) {
                lab.color = colorHex;
            } else {
                lab.color = color().fromHEX(colorHex);
            }
        }
        let spine = node.getComponent(sp.Skeleton);
        if (spine) {
            if (colorHex instanceof Color) {
                spine.color = colorHex;
            } else {
                spine.color = color().fromHEX(colorHex);
            }
        }
        if (deep) {
            node.children.forEach(item => {
                this.setNodeColorHex(item, colorHex, deep, notNode);
            })
        }
    }

    static setSpineColor(node: Node, color: Color) {
        if (!node || node == null || !isValid(node)) {
            return;
        }
        let spine = node.getComponent(sp.Skeleton);
        if (spine) {
            spine.color = color;
        }
    }

    static getSpineColor(node: Node) {
        if (!node || node == null || !isValid(node)) {
            return Color.WHITE;
        }
        let spine = node.getComponent(sp.Skeleton);
        if (spine) {
            return spine.color;
        }
        return Color.WHITE;
    }

    /**
     * 设置节点激活
     * @param node 
     * @param active 
     */
    static setNodeActive(node: Node, active: boolean) {
        if (node && isValid(node)) {
            node.active = active;
        }
    }

    /**获取按钮 */
    static getBtnLayout(node: Node, name: BtnLayoutName) {
        if (!node) return
        return node.getChildByName("_layout")?.getChildByName(name);
    }
    /**
     * 设置节点大小
     * @param node 
     * @param w 
     * @param h 
     * @returns 
     */
    static setNodeSize(node: Node, w: number, h: number) {
        if (!node || !isValid(node)) {
            return;
        }
        let comp = node.getComponent(UITransform) || node.addComponent(UITransform);
        if (comp) {
            comp.setContentSize(w, h);
        }
    }

    /**
     * 设置节点组
     * @param node 
     * @param layer 
     * @param deep 深入子节点也更新 默认true
     */
    static setNodeLayer(node: Node, layer: Layers.Enum, deep = true) {
        if (!node || !isValid(node)) {
            return;
        }
        node.layer = layer;
        if (deep) {
            node.children.forEach(item => {
                this.setNodeLayer(item, layer, deep);
            });
        }
    }

    /**
     * 设置红点
     * @param node 
     * @param show 
     * @returns 
     */
    static setDotActive(node: Node, show: boolean) {
        if (!node || !isValid(node)) return;
        let item = node.getChildByName("_redDot");
        if (item) {
            this.setNodeDot(item, show);
        }
    }

    /**
     * 设置红点
     * @param node 
     * @param show 
     * @returns 
     */
    static setNodeDot(node: Node, show: boolean) {
        if (!node || !isValid(node)) return;
        if (node) {
            node.active = show;
        }
    }

    /**
     * 设置红点文本
     * @param node 
     * @param content 
     * @returns 
     */
    static setDotLabel(node: Node, content: string | number) {
        if (!node || !isValid(node)) return;
        let item = node.getChildByPath("_redDot/_labRed");
        if (item) {
            CompUtils.setLabel(item, content);
        }
    }

    /**
     * 在指定位置是与在节点内部
     * @param pos 坐标
     * @param node 节点
     * @returns 
     */
    static existNode(pos: Vec2, node: Node) {
        let trans = node.getComponent(UITransform)
        return trans.getBoundingBoxToWorld().contains(pos);
    }

    /**
     * 印章动画
     * @param node 
     * @param cb 
     */
    static tweenSeal(node: Node, cb?) {
        CompUtils.setOpacity(node, 0);
        CompUtils.setNodeActive(node, true);
        let op = node.getComponent(UIOpacity);
        node.setScale(3, 3, 3);
        tween(node).to(0.4, { scale: v3(1, 1, 1) }).call(() => {
            cb && cb();
        }).start();
        tween(op).to(0.4, { opacity: 255 }).start();
    }

    /**
     * 印章动画
     * @param node 
     * @param time 
     * @param cb 
     */
    static tweenOpacityShow(node: Node, time: number = 0.4, cb?) {
        CompUtils.setOpacity(node, 0);
        CompUtils.setNodeActive(node, true);
        let op = node.getComponent(UIOpacity);
        tween(op).to(time, { opacity: 255 }).call(() => {
            cb && cb();
        }).start();
    }

    /**
     * 小到大渐显动画
     * @param node 
     * @param cb 
     */
    static tweenScale(node: Node, cb?) {
        CompUtils.setOpacity(node, 0);
        CompUtils.setNodeActive(node, true);
        let op = node.getComponent(UIOpacity);
        node.setScale(0.5, 0.5, 0.5);
        tween(node).to(0.4, { scale: v3(1, 1, 1) }).call(() => {
            cb && cb();
        }).start();
        tween(op).to(0.4, { opacity: 255 }).start();
    }


    static seriliseItemChildren(root: any, c: Node) {
        if (!root || !c) {
            return
        }
        if (!root["_items"]) {
            root["_items"] = {};
            for (let i = 0; i < c.children.length; i++) {
                const n = c.children[i];
                if (n.name[0] == "_") {
                    continue;
                }
                root["_items"][n.name] = n;
                this._seriliseItemChildren(root, n);
            }
        }
    }
    private static _seriliseItemChildren(root: any, c: Node) {
        for (let i = 0; i < c.children.length; i++) {
            const n = c.children[i];
            if (n.name[0] == "_") {
                continue;
            }
            root["_items"][n.name] = n;
            this._seriliseItemChildren(root, n);
        }
    }


    static initLayout(layout: Node, len: number) {
        if (!layout) {
            return;
        }
        let item = layout.children[0];
        if (!item) {
            return;
        }
        for (let i = layout.children.length; i < len; i++) {
            let node = instantiate(item)
            layout.addChild(node);
        }
    }

    /**刷新Content */
    static resetContent(content: Node, length: number) {
        for (let i = 1; i < length; i++) {
            if (content.children[i]) {
                continue;
            }
            const item = content.children[0];
            let node = instantiate(item);
            content.addChild(node);
        }
        if (length == 0) {
            CompUtils.setNodeActive(content.children[0], false);
        }
        for (let i = 1; i < content.children.length; i++) {
            CompUtils.setNodeActive(content.children[i], false);
        }
    }

    static setContentNum(content: Node, num: number) {
        if (!content || !isValid(content)) {
            return;
        }
        let nodes = content.children;
        for (let i = 0; i < nodes.length; i++) {
            CompUtils.setNodeActive(nodes[i], i < num);
        }
    }

    static setNodeOpacity(node: Node, opacity: number, deep = true) {
        if (!node || !isValid(node)) return;
        let comp = node.getComponent(Sprite) || node.getComponent(Label);
        comp.color = color(comp.color.a, comp.color.g, comp.color.b, opacity);
        if (deep) {
            node.children.forEach(item => {
                this.setNodeOpacity(item, opacity, deep);
            })
        }
    }

    static setNodePosition(node: Node, x: number, y: number) {
        if (!node || !isValid(node)) return;
        node.setPosition(x, y);
    }
}
if (DEBUG) {
    window["CompUtils"] = CompUtils;
}