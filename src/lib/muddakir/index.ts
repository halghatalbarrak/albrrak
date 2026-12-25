// منطق المُدَّكِر النقيّ (المرحلة ٢): دوالّ بلا قاعدةٍ ولا شاشات، كل أرقامها من Setting/المصحف.
export * from "./types";
export { makkahDayDate, makkahDayStart, makkahDayBounds, dayDiff, epochDay } from "./makkah-day";
export {
  newFacesForDay,
  pageContaining,
  deriveStages,
  stageForPage,
  stageSequence,
  memorizationOrder,
  type MushafFaceData,
  type StageBound,
} from "./mushaf-faces";
export { juzBoundsFromHizb, type HizbRow, type JuzBound } from "./juz-from-hizb";
export { ribatWindow } from "./ribat";
export { reviewSliceForDay, type ReviewFaceInput } from "./review";
export { foldDay, faceCounter, type FoldEvent, type FaceCounters, type DayFoldResult } from "./day-fold";
export { buildEvent, toFoldEvent, browserDeps, type DeviceEventInput, type BuildDeps } from "./event-build";
export { EventQueue, MemoryQueueStore, type QueuedEvent, type QueueStore, type Sender } from "./event-queue";
export {
  wardDayLengths,
  wardsPerKhatma,
  degreeWardCount,
  locateWardInDegree,
  wardAyahBound,
  composeDayWards,
  locateInLadder,
  type AyahBound as WardAyahBound,
  type WardSlot,
  type WardLocation,
  type LadderDegree,
  type LadderLocation,
} from "./ward";
export { foldWardDays, type WardDayEntry, type WardDayResult, type WardFold, type WardDayStatus } from "./ward-fold";
export { dayPortion, isWhole, pagesOf, pathFrom, remainingFaces, sharedFaces, stagesFrom, toRanges, type FaceRange } from "./path";
export * from "./quran-day";
export * from "./quran-day-live";
