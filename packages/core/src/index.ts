export * from './types.js'
export type * from './ports.js'
export { RULES_VERSION, parseRulesVersion, majorOf } from './version.js'
export { rulesFor, currentRules, type Rules } from './rules.js'
export { canonicalJson } from './canonical.js'
export {
  clipBox,
  pointsToTenthMm,
  roundHalfAwayFromZero,
  sizeClassOf,
  A0_TENTH_MM,
  A0_TOLERANCE_TENTH_MM,
  HOME_PRINT_SIZES_TENTH_MM,
  HOME_PRINT_TOLERANCE_TENTH_MM,
} from './geometry.js'
export { HASH_CHUNK_BYTES, HEADER_SCAN_BYTES, layerIdOf } from './analyse.js'
export { classifyLayer, isSizeName, normaliseName, IGNORED_KEYWORDS, SHARED_KEYWORDS, SIZE_GROUP_WORDS } from './classify.js'
export { vatFromInclusive } from './price.js'
export { isWellFormedSelection } from './validate.js'
export { TOGETHER_JOB_KEY, TOGETHER_JOB_LABEL } from './plan.js'

import { currentRules } from './rules.js'

/** The six functions under the current RULES_VERSION. */
export const analysePdf = currentRules.analysePdf
export const suggestClassification = currentRules.suggestClassification
export const validateSelection = currentRules.validateSelection
export const priceLine = currentRules.priceLine
export const verifyFacts = currentRules.verifyFacts
export const planPrint = currentRules.planPrint
