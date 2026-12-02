window.GUITU_HD = {
    size: [320, 180],
    battle: { x: 700, y: 159, width: 192, height: 108 },
    chassis: { src: 'parts/chassis.png', x: 122, y: 27, width: 134, height: 140 },
    drawOrder: ['special', 'main', 'secondary'],
    slots: [
        {
            id: 'main',
            label: '主炮',
            mount: [161, 89],
            options: [
                { id: 'none', label: '空炮座' },
                { id: 'light', label: '轻型主炮', itemId: 'item.first_main_gun', src: 'parts/main-light.png', x: 93, y: 80, width: 75, height: 19, muzzle: [95, 89] },
                { id: 'long', label: '长管主炮', itemId: 'item.r01.long_cannon', src: 'parts/main-long.png', x: 46, y: 79, width: 123, height: 20, muzzle: [49, 89] },
            ],
        },
        {
            id: 'secondary',
            label: '副炮',
            mount: [213, 77],
            options: [
                { id: 'none', label: '空挂点' },
                { id: 'single', label: '20mm 机关炮', itemId: 'item.r01.20mm', src: 'parts/secondary-20mm.png', x: 179, y: 60, width: 46, height: 18, muzzle: [181, 67] },
                { id: 'twin', label: '双联副炮（样式）', src: 'parts/secondary-twin.png', x: 179, y: 58, width: 49, height: 20, muzzle: [181, 64] },
            ],
        },
        {
            id: 'special',
            label: 'S-E',
            mount: [245, 99],
            options: [
                { id: 'none', label: '空导轨' },
                { id: 'pod', label: '装甲发射箱（样式）', src: 'parts/special-pod.png', x: 218, y: 65, width: 55, height: 38, muzzle: [226, 74] },
                { id: 'rockets', label: '外露火箭弹架（样式）', src: 'parts/special-rockets.png', x: 224, y: 60, width: 49, height: 43, muzzle: [237, 62] },
            ],
        },
    ],
    preset: { main: 'none', secondary: 'none', special: 'none' },
};
