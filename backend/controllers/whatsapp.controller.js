const prisma = require('../config/database');
const { getCache, setCache, invalidateCache } = require('../utils/cache');
const { parsePositiveInt } = require('../utils/controllerHelpers');

const getAllGroups = async (req, res, next) => {
  try {
    const cached = getCache('whatsapp:all');
    if (cached) {
      return res.status(200).json(cached);
    }

    const groups = await prisma.withQueryTimeout(
      prisma.whatsappGroup.findMany({
        where: { isActive: true },
        include: { district: { select: { id: true, nameEn: true, nameTa: true, slug: true } } },
        orderBy: { district: { nameEn: 'asc' } },
      }),
      10000,
      'WhatsApp groups query'
    );
    const payload = { success: true, data: groups };
    setCache('whatsapp:all', payload, 60000);
    return res.status(200).json(payload);
  } catch (err) {
    next(err);
  }
};

const getGroupByDistrict = async (req, res, next) => {
  try {
    const districtId = parsePositiveInt(req.params.districtId);
    if (!districtId) {
      return res.status(400).json({ success: false, message: 'Invalid district ID' });
    }

    const cacheKey = `whatsapp:district:${districtId}`;
    const cached = getCache(cacheKey);
    if (cached) {
      return res.status(200).json(cached);
    }

    const group = await prisma.withQueryTimeout(
      prisma.whatsappGroup.findFirst({
        where: { districtId, isActive: true },
        include: { district: { select: { nameEn: true, nameTa: true } } },
      }),
      10000,
      'WhatsApp district group query'
    );

    if (!group) {
      return res.status(404).json({ success: false, message: 'WhatsApp group not found for this district' });
    }

    const payload = { success: true, data: group };
    setCache(cacheKey, payload, 60000);
    return res.status(200).json(payload);
  } catch (err) {
    next(err);
  }
};

const createGroup = async (req, res, next) => {
  try {
    const { districtId, groupName, inviteLink } = req.body;
    const parsedDistrictId = parsePositiveInt(districtId);
    if (!parsedDistrictId) {
      return res.status(400).json({ success: false, message: 'Valid districtId is required' });
    }

    const group = await prisma.whatsappGroup.create({
      data: { districtId: parsedDistrictId, groupName, inviteLink },
    });
    invalidateCache('whatsapp:');
    invalidateCache('districts:');

    return res.status(201).json({ success: true, data: group });
  } catch (err) {
    next(err);
  }
};

const updateGroup = async (req, res, next) => {
  try {
    const groupId = parsePositiveInt(req.params.id);
    if (!groupId) {
      return res.status(400).json({ success: false, message: 'Invalid group ID' });
    }
    const { groupName, inviteLink, isActive } = req.body;

    const existing = await prisma.whatsappGroup.findUnique({ where: { id: groupId } });
    if (!existing) {
      return res.status(404).json({ success: false, message: 'Group not found' });
    }

    // District Admin can only update own district's group
    if (req.user.role === 'DISTRICT_ADMIN' && existing.districtId !== req.user.districtId) {
      return res.status(403).json({ success: false, message: 'Forbidden' });
    }

    const group = await prisma.whatsappGroup.update({
      where: { id: groupId },
      data: { groupName, inviteLink, isActive },
    });
    invalidateCache('whatsapp:');
    invalidateCache('districts:');

    return res.status(200).json({ success: true, data: group });
  } catch (err) {
    next(err);
  }
};

module.exports = { getAllGroups, getGroupByDistrict, createGroup, updateGroup };
