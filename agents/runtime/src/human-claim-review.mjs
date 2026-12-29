import { classifyResearchPublisher } from "./research-publisher-policy.mjs";

const MAX_CLAIMS = 40;
const MIN_NOTE_CHARS = 20;
const MAX_NOTE_CHARS = 500;
export const MAX_TOTAL_REVIEW_NOTE_BYTES = 16 * 1024;
const MAX_FUTURE_SKEW_MS = 5 * 60 * 1000;
const DECISIONS = new Set(["supported", "unsupported", "needs_revision"]);
const EVIDENCE_DECISIONS = new Set(["supports", "contradicts", "insufficient"]);

function cleanString(value) {
  return typeof value === "string" ? value.trim() : "";
}

function validReviewerRef(value) {
  return /^[a-zA-Z0-9][a-zA-Z0-9._:-]{2,63}$/.test(value);
}

function validIsoTimestamp(value, now) {
  if (typeof value !== "string") return false;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) &&
    new Date(parsed).toISOString() === value &&
    parsed <= now + MAX_FUTURE_SKEW_MS;
}

function validEvidenceSnapshot(sources) {
  if (!Array.isArray(sources) || sources.length < 2 || sources.length > 4) return false;
  const hosts = new Set();
  const urls = new Set();
  for (const source of sources) {
    if (typeof source?.url !== "string" || typeof source?.host !== "string" ||
        typeof source?.excerpt !== "string" || source.excerpt.length < 80 ||
        source.excerpt.length > 600) return false;
    try {
      const url = new URL(source.url);
      if (url.protocol !== "https:" || url.username || url.password ||
          (url.port && url.port !== "443") || url.hostname !== source.host ||
          !classifyResearchPublisher(source.source, url.href).accepted) return false;
      if (urls.has(url.href) || hosts.has(url.hostname)) return false;
      urls.add(url.href);
      hosts.add(url.hostname);
    } catch {
      return false;
    }
  }
  return hosts.size >= 2;
}

async function fingerprintClaim(claim) {
  if (!globalThis.crypto?.subtle || typeof TextEncoder === "undefined") {
    throw new Error("sha256_unavailable");
  }
  const snapshot = {
    claim_id: claim.claim_id,
    claim: claim.claim,
    sources: claim.sources.map(source => ({
      source: source.source,
      title: source.title,
      url: source.url,
      host: source.host,
      excerpt: source.excerpt
    }))
  };
  const bytes = new TextEncoder().encode(JSON.stringify(snapshot));
  const digest = await globalThis.crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
}

async function fingerprintReviewDecision(reviewedClaim) {
  if (!globalThis.crypto?.subtle || typeof TextEncoder === "undefined") {
    throw new Error("sha256_unavailable");
  }
  const snapshot = {
    claim_id: reviewedClaim.claim_id,
    claim: reviewedClaim.claim,
    decision: reviewedClaim.decision,
    reviewer_note: reviewedClaim.reviewer_note,
    reviewer_ref: reviewedClaim.reviewer_ref,
    reviewed_at: reviewedClaim.reviewed_at,
    claim_fingerprint_sha256: reviewedClaim.claim_fingerprint_sha256,
    evidence_urls: reviewedClaim.evidence_urls,
    evidence_reviews: reviewedClaim.evidence_reviews
  };
  const bytes = new TextEncoder().encode(JSON.stringify(snapshot));
  const digest = await globalThis.crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
}

/**
 * Record a complete, explicit human review of a traceable claim batch.
 * A "supported" decision records the reviewer's judgment about the cited
 * excerpts; it does not certify truth, originality, legal clearance, or release.
 */
export async function recordHumanClaimReview(ledger, decisions, reviewer, {
  now = Date.now()
} = {}) {
  if (ledger?.status !== "all_claims_traceable_pending_human_review" ||
      ledger?.safety?.human_review_required !== true ||
      ledger?.safety?.publication_authorized !== false ||
      !Array.isArray(ledger.claims) || ledger.claims.length < 1 ||
      ledger.claims.length > MAX_CLAIMS) {
    return { ok: false, status: "invalid_review_ledger" };
  }

  const reviewerRef = cleanString(reviewer?.reviewer_ref);
  const reviewedAt = reviewer?.reviewed_at;
  if (!validReviewerRef(reviewerRef) || !validIsoTimestamp(reviewedAt, now)) {
    return { ok: false, status: "invalid_reviewer_metadata" };
  }
  if (!Array.isArray(decisions) || decisions.length !== ledger.claims.length) {
    return { ok: false, status: "review_decisions_incomplete" };
  }

  const claimById = new Map();
  for (const claim of ledger.claims) {
    if (typeof claim?.claim_id !== "string" ||
        !/^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,63}$/.test(claim.claim_id) ||
        typeof claim.claim !== "string" || !claim.claim.trim() ||
        claim.status !== "traceable_evidence_pending_human_review" ||
        !validEvidenceSnapshot(claim.sources) ||
        claimById.has(claim.claim_id)) {
      return { ok: false, status: "invalid_review_ledger_claim" };
    }
    claimById.set(claim.claim_id, claim);
  }

  const totalNoteBytes = decisions.reduce((total, item) => {
    const claimNote = cleanString(item?.reviewer_note);
    const evidenceNotes = Array.isArray(item?.evidence_reviews)
      ? item.evidence_reviews.map(review => cleanString(review?.reviewer_note))
      : [];
    return total + new TextEncoder().encode([claimNote, ...evidenceNotes].join("")).byteLength;
  }, 0);
  if (totalNoteBytes > MAX_TOTAL_REVIEW_NOTE_BYTES) {
    return { ok: false, status: "review_note_budget_exceeded" };
  }

  const decisionById = new Map();
  for (const item of decisions) {
    const claimId = item?.claim_id;
    const decision = item?.decision;
    const note = cleanString(item?.reviewer_note);
    if (typeof claimId !== "string" || !claimById.has(claimId) ||
        decisionById.has(claimId) || !DECISIONS.has(decision) ||
        note.length < MIN_NOTE_CHARS || note.length > MAX_NOTE_CHARS) {
      return { ok: false, status: "invalid_review_decision" };
    }
    const claim = claimById.get(claimId);
    const evidenceReviews = item?.evidence_reviews;
    if (!Array.isArray(evidenceReviews) || evidenceReviews.length !== claim.sources.length ||
        evidenceReviews.some((review, index) =>
          review?.source_url !== claim.sources[index].url ||
          !EVIDENCE_DECISIONS.has(review?.decision) ||
          typeof review?.reviewer_note !== "string" ||
          cleanString(review.reviewer_note).length < MIN_NOTE_CHARS ||
          cleanString(review.reviewer_note).length > MAX_NOTE_CHARS
        ) || (decision === "supported" && evidenceReviews.some(review => review.decision !== "supports"))) {
      return { ok: false, status: "evidence_reviews_incomplete_or_inconsistent" };
    }
    decisionById.set(claimId, {
      decision,
      reviewer_note: note,
      evidence_reviews: evidenceReviews.map(review => ({
        source_url: review.source_url,
        decision: review.decision,
        reviewer_note: cleanString(review.reviewer_note)
      }))
    });
  }

  if (decisionById.size !== claimById.size) {
    return { ok: false, status: "review_decisions_incomplete" };
  }

  const reviewedClaims = [];
  for (const claim of ledger.claims) {
    const review = decisionById.get(claim.claim_id);
    const reviewedClaim = {
      claim_id: claim.claim_id,
      claim: claim.claim,
      decision: review.decision,
      reviewer_note: review.reviewer_note,
      reviewer_ref: reviewerRef,
      reviewed_at: reviewedAt,
      claim_fingerprint_sha256: await fingerprintClaim(claim),
      evidence_urls: claim.sources.map(source => source.url),
      evidence_reviews: review.evidence_reviews
    };
    reviewedClaim.review_fingerprint_sha256 = await fingerprintReviewDecision(reviewedClaim);
    reviewedClaims.push(reviewedClaim);
  }

  return {
    ok: true,
    status: "human_review_recorded_pending_release_gates",
    reviewer_ref: reviewerRef,
    reviewed_at: reviewedAt,
    claims_received: ledger.claims.length,
    claims_reviewed: reviewedClaims.length,
    claims: reviewedClaims,
    limitations: [
      "The recorded decision is the named reviewer's judgment about the cited excerpts, not an automated fact-check.",
      "A supported decision does not establish truth, source authority, originality, license compatibility, or copyright clearance.",
      "This record does not authorize article drafting, catalog writes, public publication, or social posting."
    ],
    safety: {
      human_review_recorded: true,
      publication_authorized: false,
      draft_created: false,
      catalog_modified: false,
      content_published: false,
      social_post_published: false
    }
  };
}


/**
 * Return a conservative byte bound for a valid review record for this ledger.
 * Reviewer notes are modeled as one-byte control characters because JSON
 * escapes each as six ASCII bytes; this bounds serialization expansion under
 * the aggregate UTF-8 note budget.
 */
export function estimateMaxHumanClaimReviewRecordBytes(ledger) {
  if (!Array.isArray(ledger?.claims) || ledger.claims.length < 1 ||
      ledger.claims.length > MAX_CLAIMS ||
      ledger.claims.some(claim => !Array.isArray(claim?.sources) ||
        claim.sources.length < 2 || claim.sources.length > 4)) return Infinity;

  const slots = ledger.claims.flatMap(claim => [null, ...claim.sources]);
  const noteLengths = slots.map(() => 20);
  let remainingBytes = MAX_TOTAL_REVIEW_NOTE_BYTES - noteLengths.length * 20;
  if (remainingBytes < 0) return Infinity;
  for (let index = 0; index < noteLengths.length && remainingBytes > 0; index += 1) {
    const extra = Math.min(480, remainingBytes);
    noteLengths[index] += extra;
    remainingBytes -= extra;
  }
  const notes = noteLengths.map(length => "\u0000".repeat(length));
  let noteIndex = 0;
  const reviewerRef = "a" + "x".repeat(63);
  const reviewedAt = "9999-12-31T23:59:59.999Z";
  const claims = ledger.claims.map(claim => {
    const reviewedClaim = {
      claim_id: claim.claim_id,
      claim: claim.claim,
      decision: "needs_revision",
      reviewer_note: notes[noteIndex++],
      reviewer_ref: reviewerRef,
      reviewed_at: reviewedAt,
      claim_fingerprint_sha256: "f".repeat(64),
      evidence_urls: claim.sources.map(source => source.url),
      evidence_reviews: claim.sources.map(source => ({
        source_url: source.url,
        decision: "insufficient",
        reviewer_note: notes[noteIndex++]
      }))
    };
    reviewedClaim.review_fingerprint_sha256 = "f".repeat(64);
    return reviewedClaim;
  });
  const skeleton = {
    ok: true,
    status: "human_review_recorded_pending_release_gates",
    reviewer_ref: reviewerRef,
    reviewed_at: reviewedAt,
    claims_received: claims.length,
    claims_reviewed: claims.length,
    claims,
    limitations: [
      "The recorded decision is the named reviewer's judgment about the cited excerpts, not an automated fact-check.",
      "A supported decision does not establish truth, source authority, originality, license compatibility, or copyright clearance.",
      "This record does not authorize article drafting, catalog writes, public publication, or social posting."
    ],
    safety: {
      human_review_recorded: true,
      publication_authorized: false,
      draft_created: false,
      catalog_modified: false,
      content_published: false,
      social_post_published: false
    }
  };
  return new TextEncoder().encode(JSON.stringify(skeleton)).byteLength;
}
