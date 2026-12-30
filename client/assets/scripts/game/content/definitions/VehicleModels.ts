export const vehicleModels = {
    'vehicle.reclaimed_tank': { number:'01', key:'01-guitu', name:'归途' },
    'vehicle.workshop.sandlark': { number:'02', key:'02-sandcrest', name:'沙脊' },
    'vehicle.workshop.sluice': { number:'03', key:'03-fieldhaven', name:'白栈' },
    'vehicle.workshop.reed': { number:'04', key:'04-capeshell', name:'岬盾' },
    'vehicle.workshop.railskate': { number:'05', key:'05-arcstep', name:'弧阶' },
    'vehicle.workshop.wayfarer': { number:'06', key:'06-saltbank', name:'盐垒' },
    'vehicle.workshop.sandfin': { number:'07', key:'07-duskbronze', name:'暮铜' },
    'vehicle.workshop.stonework': { number:'08', key:'08-stoneforge', name:'磐炉' },
    'vehicle.workshop.redfang': { number:'09', key:'09-redfang', name:'赤牙', hidden:true },
} as const;

export type VehicleModel = typeof vehicleModels[keyof typeof vehicleModels];

/** Workshop vehicles share the light chassis. Paint follows the model even after renaming or changing drivers. */
export function vehiclePaint(templateId: string | undefined): string | undefined {
    switch (templateId) {
        case 'vehicle.workshop.ranger': return '#ffc76a';
        case 'vehicle.workshop.loaner': return '#8cdeff';
    }
}

export function vehicleArtTemplate(templateId:string | undefined):string | undefined {
    return vehiclePaint(templateId) ? 'vehicle.reclaimed_tank' : templateId;
}

/** A display name or replacement part can change without changing the vehicle model. */
export function vehicleModel(templateId: string | undefined): VehicleModel | undefined {
    return templateId && Object.prototype.hasOwnProperty.call(vehicleModels, templateId)
        ? vehicleModels[templateId as keyof typeof vehicleModels] : undefined;
}
