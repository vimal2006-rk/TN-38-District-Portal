/**
 * Safe WebP Conversion & Verification Tool for Existing Images
 *
 * Modes:
 *   node backend/scripts/optimizeExistingMedia.js --public-images
 *     Inspects frontend/public image assets, ensures WebP variants exist, and prints byte savings.
 *
 *   node backend/scripts/optimizeExistingMedia.js --db [--apply]
 *     Scans uploaded_media records in PostgreSQL in small batches.
 *     By default (--dry-run), reports non-WebP or oversized image records without modifying data.
 *     With --apply, converts to WebP, verifies image dimensions & buffer integrity first, and
 *     only updates if smaller; never deletes original database records.
 */
require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });

const fs = require('fs');
const path = require('path');
const sharp = require('sharp');
const prisma = require('../config/database');

sharp.concurrency(1);
sharp.cache(false);

const args = new Set(process.argv.slice(2));
const applyChanges = args.has('--apply');
const checkPublic = args.has('--public-images') || !args.has('--db');
const checkDb = args.has('--db');

const inspectPublicImages = async () => {
  const publicDir = path.join(__dirname, '..', '..', 'frontend', 'public');
  const pairs = [
    ['hero/hero-1.jpg', 'hero/hero-1.webp', 1200, 82],
    ['hero/hero-2.jpg', 'hero/hero-2.webp', 1200, 82],
    ['logo.jpg', 'logo.webp', 512, 85],
    ['tmssa-qr.png', 'tmssa-qr.webp', 600, 88],
  ];

  console.log('\n=== Static Public Asset WebP Report ===');
  let totalOrig = 0;
  let totalWebp = 0;

  for (const [srcRel, dstRel, maxDim, quality] of pairs) {
    const srcPath = path.join(publicDir, srcRel);
    const dstPath = path.join(publicDir, dstRel);
    if (!fs.existsSync(srcPath)) continue;

    const origSize = fs.statSync(srcPath).size;
    if (!fs.existsSync(dstPath) && applyChanges) {
      const webpBuf = await sharp(srcPath)
        .rotate()
        .resize({ width: maxDim, height: maxDim, fit: 'inside', withoutEnlargement: true })
        .webp({ quality, effort: 4 })
        .toBuffer();
      await sharp(webpBuf).metadata();
      fs.writeFileSync(dstPath, webpBuf);
    }

    const webpSize = fs.existsSync(dstPath) ? fs.statSync(dstPath).size : origSize;
    totalOrig += origSize;
    totalWebp += webpSize;
    const savedPct = (((origSize - webpSize) / origSize) * 100).toFixed(1);
    console.log(
      `- ${srcRel} (${(origSize / 1024).toFixed(1)} KB) -> ${dstRel} (${(webpSize / 1024).toFixed(1)} KB) [${savedPct}% smaller]`
    );
  }

  if (totalOrig > 0) {
    const totalPct = (((totalOrig - totalWebp) / totalOrig) * 100).toFixed(1);
    console.log(
      `Total static asset payload: ${(totalOrig / 1024).toFixed(1)} KB -> ${(totalWebp / 1024).toFixed(1)} KB (${totalPct}% reduction)`
    );
  }
};

const optimizeDatabaseMedia = async () => {
  console.log(`\n=== Database uploaded_media WebP Audit (${applyChanges ? 'APPLY' : 'DRY-RUN'}) ===`);
  const metas = await prisma.uploadedMedia.findMany({
    select: { id: true, filename: true, mimeType: true, size: true },
    orderBy: { createdAt: 'desc' },
  });

  console.log(`Found ${metas.length} stored media records.`);
  let candidateCount = 0;
  let savedBytes = 0;
  let updatedCount = 0;

  for (const item of metas) {
    if (!item.mimeType?.startsWith('image/')) continue;
    const isWebp = item.mimeType === 'image/webp';
    if (isWebp && item.size <= 350 * 1024) continue;

    const record = await prisma.uploadedMedia.findUnique({
      where: { id: item.id },
      select: { data: true },
    });
    if (!record?.data) continue;

    const origBuf = Buffer.isBuffer(record.data) ? record.data : Buffer.from(record.data);
    try {
      const meta = await sharp(origBuf, { failOn: 'none' }).metadata();
      const needsResize = (meta.width || 0) > 1600 || (meta.height || 0) > 1600;
      if (isWebp && !needsResize && origBuf.length <= 400 * 1024) continue;

      candidateCount++;
      const webpBuf = await sharp(origBuf, { failOn: 'none' })
        .rotate()
        .resize({ width: 1600, height: 1600, fit: 'inside', withoutEnlargement: true })
        .webp({ quality: 82, effort: 4 })
        .toBuffer();

      const verifyMeta = await sharp(webpBuf).metadata();
      if (!verifyMeta.width || webpBuf.length >= origBuf.length) {
        continue;
      }

      const diff = origBuf.length - webpBuf.length;
      savedBytes += diff;
      const baseName = (item.filename || 'image').replace(/\.[^/.]+$/, '');
      console.log(
        `  * ${item.id} (${item.mimeType}, ${(origBuf.length / 1024).toFixed(1)} KB -> ${(webpBuf.length / 1024).toFixed(1)} KB)`
      );

      if (applyChanges) {
        await prisma.uploadedMedia.update({
          where: { id: item.id },
          data: {
            filename: `${baseName}.webp`.slice(0, 200),
            mimeType: 'image/webp',
            size: webpBuf.length,
            data: webpBuf,
          },
        });
        updatedCount++;
      }
    } catch (err) {
      console.warn(`  ! Skipped ${item.id}: ${err.message}`);
    }
  }

  console.log(
    `Candidates: ${candidateCount}, Updated: ${updatedCount}, Potential/Actual Savings: ${(savedBytes / 1024).toFixed(1)} KB`
  );
};

(async () => {
  try {
    if (checkPublic) await inspectPublicImages();
    if (checkDb) await optimizeDatabaseMedia();
  } finally {
    await prisma.disconnectDatabase();
  }
})();
