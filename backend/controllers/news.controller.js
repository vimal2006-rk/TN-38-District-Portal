const prisma = require('../config/database');
const { logActivity } = require('../services/activityLog.service');
const { resolveUploadedFileUrl, deleteStoredMediaByUrl } = require('../middleware/upload.middleware');
const { getCache, setCache, invalidateCache } = require('../utils/cache');
const { parsePositiveInt, parsePagination, setPublicCacheHeaders } = require('../utils/controllerHelpers');

const getAllNews = async (req, res, next) => {
  try {
    const { districtId, search, status } = req.query;
    const isAdmin = req.user && (req.user.role === 'SUPER_ADMIN' || req.user.role === 'DISTRICT_ADMIN');

    const where = {};
    if (districtId) {
      const parsedDistrictId = parsePositiveInt(districtId);
      if (parsedDistrictId) where.districtId = parsedDistrictId;
    }

    if (!isAdmin) {
      where.isPublished = true;
    } else if (status === 'published') {
      where.isPublished = true;
    } else if (status === 'draft') {
      where.isPublished = false;
    }

    if (search && search.trim()) {
      const q = search.trim();
      where.OR = [
        { titleEn: { contains: q, mode: 'insensitive' } },
        { titleTa: { contains: q, mode: 'insensitive' } },
        { contentEn: { contains: q, mode: 'insensitive' } },
        { contentTa: { contains: q, mode: 'insensitive' } },
      ];
    }

    const { usePagination, pageNum, pageSize } = parsePagination(req.query, 12, 50);

    const cacheKey = !isAdmin && !search
      ? `news:public:${districtId || 'all'}:${usePagination ? `${pageNum}:${pageSize}` : 'all'}`
      : null;
    if (cacheKey) {
      const cached = getCache(cacheKey);
      if (cached) {
        setPublicCacheHeaders(res, 60, 300);
        return res.status(200).json(cached);
      }
    }

    const [news, total] = await prisma.withQueryTimeout(
      Promise.all([
        prisma.news.findMany({
          where,
          orderBy: [{ publishedAt: 'desc' }, { createdAt: 'desc' }],
          select: {
            id: true,
            districtId: true,
            titleEn: true,
            titleTa: true,
            contentEn: true,
            contentTa: true,
            imageUrl: true,
            isPublished: true,
            publishedAt: true,
            createdAt: true,
            district: { select: { id: true, nameEn: true, nameTa: true } },
          },
          ...(usePagination ? { skip: (pageNum - 1) * pageSize, take: pageSize } : {}),
        }),
        prisma.news.count({ where }),
      ]),
      12000,
      'News list query'
    );

    const payload = {
      success: true,
      data: news,
      pagination: {
        total,
        page: pageNum,
        limit: pageSize,
        totalPages: Math.ceil(total / pageSize) || 1,
      },
    };

    if (cacheKey) {
      setCache(cacheKey, payload, 60000);
      setPublicCacheHeaders(res, 60, 300);
    } else if (isAdmin) {
      res.set('Cache-Control', 'no-store');
    }

    return res.status(200).json(payload);
  } catch (err) {
    next(err);
  }
};

const getNewsById = async (req, res, next) => {
  try {
    const newsId = parsePositiveInt(req.params.id);
    if (!newsId) {
      return res.status(400).json({ success: false, message: 'Invalid news ID' });
    }
    const isAdmin = req.user && (req.user.role === 'SUPER_ADMIN' || req.user.role === 'DISTRICT_ADMIN');

    const cacheKey = !isAdmin ? `news:one:${newsId}` : null;
    if (cacheKey) {
      const cached = getCache(cacheKey);
      if (cached) {
        setPublicCacheHeaders(res, 60, 300);
        return res.status(200).json(cached);
      }
    }

    const news = await prisma.withQueryTimeout(
      prisma.news.findUnique({
        where: { id: newsId },
        include: { district: { select: { id: true, nameEn: true, nameTa: true } } },
      }),
      10000,
      'News detail query'
    );

    if (!news || (!isAdmin && !news.isPublished)) {
      return res.status(404).json({ success: false, message: 'News not found' });
    }

    const payload = { success: true, data: news };
    if (cacheKey) {
      setCache(cacheKey, payload, 60000);
      setPublicCacheHeaders(res, 60, 300);
    } else if (isAdmin) {
      res.set('Cache-Control', 'no-store');
    }
    return res.status(200).json(payload);
  } catch (err) {
    next(err);
  }
};

const createNews = async (req, res, next) => {
  try {
    const { districtId, titleEn, titleTa, contentEn, contentTa, isPublished, publishedAt } = req.body;
    const imageUrl = req.file ? resolveUploadedFileUrl(req, req.file) : req.body.imageUrl || null;
    const publishedFlag = isPublished === true || isPublished === 'true';

    if (!titleEn?.trim() && !titleTa?.trim()) {
      return res.status(400).json({ success: false, message: 'News title is required.' });
    }

    const data = {
      titleEn: (titleEn || titleTa || '').trim(),
      titleTa: (titleTa || titleEn || '').trim(),
      contentEn: (contentEn || contentTa || '').trim(),
      contentTa: (contentTa || contentEn || '').trim(),
      imageUrl,
      isPublished: publishedFlag,
      publishedAt: publishedAt ? new Date(publishedAt) : publishedFlag ? new Date() : null,
    };

    if (districtId) data.districtId = parseInt(districtId, 10);

    const news = await prisma.news.create({
      data,
      include: { district: { select: { id: true, nameEn: true, nameTa: true } } },
    });
    invalidateCache('news:');

    await logActivity({
      userId: req.user?.id,
      action: 'CREATE_NEWS',
      entityType: 'NEWS',
      entityId: news.id,
      details: `Created news: ${news.titleEn} (${news.isPublished ? 'Published' : 'Draft'})`,
      req,
    });

    return res.status(201).json({ success: true, data: news });
  } catch (err) {
    next(err);
  }
};

const updateNews = async (req, res, next) => {
  try {
    const { id } = req.params;
    const newsId = parseInt(id, 10);
    const existing = await prisma.news.findUnique({ where: { id: newsId } });
    if (!existing) {
      return res.status(404).json({ success: false, message: 'News not found' });
    }

    const { districtId, titleEn, titleTa, contentEn, contentTa, isPublished, publishedAt } = req.body;
    const imageUrl = req.file ? resolveUploadedFileUrl(req, req.file) : req.body.imageUrl;

    const data = {};
    if (titleEn !== undefined) data.titleEn = titleEn.trim();
    if (titleTa !== undefined) data.titleTa = titleTa.trim();
    if (contentEn !== undefined) data.contentEn = contentEn.trim();
    if (contentTa !== undefined) data.contentTa = contentTa.trim();
    if (imageUrl !== undefined) data.imageUrl = imageUrl || null;
    if (districtId !== undefined) data.districtId = districtId ? parseInt(districtId, 10) : null;

    if (publishedAt !== undefined) {
      data.publishedAt = publishedAt ? new Date(publishedAt) : null;
    }

    if (isPublished !== undefined) {
      data.isPublished = isPublished === true || isPublished === 'true';
      if (data.isPublished && !data.publishedAt && !existing.publishedAt) {
        data.publishedAt = new Date();
      }
    }

    const news = await prisma.news.update({
      where: { id: newsId },
      data,
      include: { district: { select: { id: true, nameEn: true, nameTa: true } } },
    });
    if (req.file && existing.imageUrl && existing.imageUrl !== news.imageUrl) {
      await deleteStoredMediaByUrl(existing.imageUrl);
    }
    invalidateCache('news:');

    await logActivity({
      userId: req.user?.id,
      action: 'UPDATE_NEWS',
      entityType: 'NEWS',
      entityId: news.id,
      details: `Updated news: ${news.titleEn}`,
      req,
    });

    return res.status(200).json({ success: true, data: news });
  } catch (err) {
    next(err);
  }
};

const deleteNews = async (req, res, next) => {
  try {
    const newsId = parseInt(req.params.id, 10);
    const existing = await prisma.news.findUnique({ where: { id: newsId } });
    if (!existing) {
      return res.status(404).json({ success: false, message: 'News not found' });
    }

    await deleteStoredMediaByUrl(existing.imageUrl);
    await prisma.news.delete({ where: { id: newsId } });
    invalidateCache('news:');

    await logActivity({
      userId: req.user?.id,
      action: 'DELETE_NEWS',
      entityType: 'NEWS',
      entityId: newsId,
      details: `Deleted news: ${existing.titleEn}`,
      req,
    });

    return res.status(200).json({ success: true, message: 'News deleted successfully' });
  } catch (err) {
    next(err);
  }
};

const togglePublish = async (req, res, next) => {
  try {
    const newsId = parseInt(req.params.id, 10);
    const existing = await prisma.news.findUnique({ where: { id: newsId } });

    if (!existing) {
      return res.status(404).json({ success: false, message: 'News not found' });
    }

    const isPublished = !existing.isPublished;
    const news = await prisma.news.update({
      where: { id: newsId },
      data: {
        isPublished,
        publishedAt: isPublished ? existing.publishedAt || new Date() : existing.publishedAt,
      },
      include: { district: { select: { id: true, nameEn: true, nameTa: true } } },
    });
    invalidateCache('news:');

    await logActivity({
      userId: req.user?.id,
      action: isPublished ? 'PUBLISH_NEWS' : 'UNPUBLISH_NEWS',
      entityType: 'NEWS',
      entityId: news.id,
      details: `${isPublished ? 'Published' : 'Unpublished'} news: ${news.titleEn}`,
      req,
    });

    return res.status(200).json({ success: true, data: news });
  } catch (err) {
    next(err);
  }
};

module.exports = { getAllNews, getNewsById, createNews, updateNews, deleteNews, togglePublish };
