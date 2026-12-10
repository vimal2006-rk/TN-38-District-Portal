const prisma = require('../config/database');
const { getCache, setCache, invalidateCache } = require('../utils/cache');
const { parsePagination, setPublicCacheHeaders } = require('../utils/controllerHelpers');

const getAllDistricts = async (req, res, next) => {
  try {
    const { isActive } = req.query;
    const where = {};
    if (isActive !== undefined) {
      where.isActive = isActive === 'true';
    }

    const { usePagination, pageNum, pageSize } = parsePagination(req.query, 38, 50);

    const cacheKey = `districts:all:${isActive ?? 'any'}:${usePagination ? `${pageNum}:${pageSize}` : 'full'}`;
    const cached = getCache(cacheKey);
    if (cached) {
      setPublicCacheHeaders(res, 120, 600);
      return res.status(200).json(cached);
    }

    const districts = await prisma.withQueryTimeout(
      prisma.district.findMany({
        where,
        select: {
          id: true,
          nameEn: true,
          nameTa: true,
          slug: true,
          isActive: true,
          whatsappGroup: {
            select: { id: true, groupName: true, inviteLink: true, isActive: true },
          },
          _count: {
            select: { members: true },
          },
        },
        orderBy: { nameEn: 'asc' },
        ...(usePagination ? { skip: (pageNum - 1) * pageSize, take: pageSize } : {}),
      }),
      12000,
      'Districts list query'
    );

    const payload = { success: true, data: districts };
    setCache(cacheKey, payload, 120000);
    setPublicCacheHeaders(res, 120, 600);
    return res.status(200).json(payload);
  } catch (err) {
    next(err);
  }
};

const getDistrictById = async (req, res, next) => {
  try {
    const { id } = req.params;
    const isNumeric = /^\d+$/.test(id);

    const cacheKey = `districts:one:${id}`;
    const cached = getCache(cacheKey);
    if (cached) {
      setPublicCacheHeaders(res, 120, 600);
      return res.status(200).json(cached);
    }

    const district = await prisma.withQueryTimeout(
      prisma.district.findFirst({
        where: isNumeric ? { id: parseInt(id, 10) } : { slug: id },
        select: {
          id: true,
          nameEn: true,
          nameTa: true,
          slug: true,
          officeAddress: true,
          contactNumber: true,
          description_en: true,
          description_ta: true,
          isActive: true,
          districtAdministrators: {
            where: { isActive: true },
            orderBy: { sortOrder: 'asc' },
            select: {
              id: true,
              nameEn: true,
              nameTa: true,
              designationEn: true,
              designationTa: true,
              phone: true,
              photoUrl: true,
            },
          },
          officBearers: {
            where: { isActive: true },
            orderBy: { sortOrder: 'asc' },
            select: {
              id: true,
              nameEn: true,
              nameTa: true,
              roleEn: true,
              roleTa: true,
              phone: true,
              photoUrl: true,
            },
          },
          whatsappGroup: {
            select: { id: true, groupName: true, inviteLink: true, isActive: true },
          },
          _count: {
            select: { members: true },
          },
        },
      }),
      12000,
      'District detail query'
    );

    if (!district) {
      return res.status(404).json({ success: false, message: 'District not found' });
    }

    const payload = { success: true, data: district };
    setCache(cacheKey, payload, 120000);
    setPublicCacheHeaders(res, 120, 600);
    return res.status(200).json(payload);
  } catch (err) {
    next(err);
  }
};

const createDistrict = async (req, res, next) => {
  try {
    const { nameEn, nameTa, slug, officeAddress, contactNumber, description_en, description_ta } = req.body;

    const district = await prisma.district.create({
      data: { nameEn, nameTa, slug, officeAddress, contactNumber, description_en, description_ta },
    });
    invalidateCache('districts:');

    return res.status(201).json({ success: true, data: district });
  } catch (err) {
    next(err);
  }
};

const updateDistrict = async (req, res, next) => {
  try {
    const { id } = req.params;
    const { nameEn, nameTa, slug, officeAddress, contactNumber, description_en, description_ta, isActive } = req.body;

    const district = await prisma.district.update({
      where: { id: parseInt(id, 10) },
      data: { nameEn, nameTa, slug, officeAddress, contactNumber, description_en, description_ta, isActive },
    });
    invalidateCache('districts:');

    return res.status(200).json({ success: true, data: district });
  } catch (err) {
    next(err);
  }
};

const deleteDistrict = async (req, res, next) => {
  try {
    const { id } = req.params;

    // Soft delete
    const district = await prisma.district.update({
      where: { id: parseInt(id, 10) },
      data: { isActive: false },
    });
    invalidateCache('districts:');

    return res.status(200).json({ success: true, message: 'District deactivated', data: district });
  } catch (err) {
    next(err);
  }
};

module.exports = { getAllDistricts, getDistrictById, createDistrict, updateDistrict, deleteDistrict };
