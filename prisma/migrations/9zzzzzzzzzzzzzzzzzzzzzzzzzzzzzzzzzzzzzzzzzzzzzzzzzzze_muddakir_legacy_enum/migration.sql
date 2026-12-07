-- ج-١٥ب: إضافة SET_START_POSITION إلى MuddakirRequestType (منفصلٌ لأنّ ADD VALUE يستلزم معاملةً مستقلّة).
ALTER TYPE "MuddakirRequestType" ADD VALUE IF NOT EXISTS 'SET_START_POSITION';
