const filename = 'party-members.tsv';
const roles = ['mechanic', 'fighter'];
const columns = ['role', 'id', 'flag', 'maxHp', 'drivingTalent', 'footTalent', 'levelBehind'];

function compilePartyMembers({ readTable, maps }) {
    const recruits = Object.values(maps).flatMap(map => map.objects)
        .filter(object => object.recruitment);
    const members = {};
    for (const row of readTable(filename, columns)) {
        const { role, id, flag } = row;
        const where = `${filename}:${readTable.lineNumber(row)}`;
        if (!roles.includes(role)) throw Error(`${where}: unknown party role ${role}`);
        if (Object.hasOwn(members, role)) throw Error(`${where}: duplicate party role ${role}`);
        if (id !== `actor.companion.${role}` || flag !== `PARTY_${role.toUpperCase()}`)
            throw Error(`${where}: keep the saved actor ID and recruitment flag for ${role}`);
        if (recruits.filter(object => object.recruitment === role).length !== 1)
            throw Error(`${where}: expected exactly one recruitment object for ${role}`);

        const integer = (key, minimum = 0) => {
            const value = Number(row[key]);
            if (!/^\d+$/.test(row[key]) || !Number.isSafeInteger(value) || value < minimum)
                throw Error(`${where}: ${key} must be an integer >= ${minimum}`);
            return value;
        };
        members[role] = { id, flag, maxHp: integer('maxHp', 1), drivingTalent: integer('drivingTalent'),
            footTalent: integer('footTalent'), levelBehind: integer('levelBehind') };
    }

    const missing = roles.filter(role => !Object.hasOwn(members, role));
    if (missing.length) throw Error(`${filename}: missing party roles ${missing.join(', ')}`);
    return members;
}

module.exports = { compilePartyMembers };
