// The self-contained passport link: the sealed record survives the trip through the link, and the seal still checks.
import { describe, expect, it } from "vitest";
import QRCode from "qrcode";
import { composeStoryWorld, storyPassportLink } from "@/lib/client/story";
import { decodePassportLink, linkFromHash } from "@/lib/core/passportLink";
import { canonicalString } from "@/lib/core/seal";
import { buildCanonical } from "@/lib/domain/views/records";
import { passportFromSealed } from "@/lib/domain/views/passport";
import { sealCanonical, verifySeal } from "@/lib/server/sealService";

describe("passport link", () => {
  it("carries the sealed record so the seal verifies, and refuses a changed link", async () => {
    const { db } = await composeStoryWorld((c) => sealCanonical(c));
    const url = (await storyPassportLink(db, "REC-0002", "https://astratest-bharat.vercel.app"))!;
    expect(url.startsWith("https://astratest-bharat.vercel.app/passport/REC-0002#s=")).toBe(true);
    const text = linkFromHash(url.slice(url.indexOf("#")))!;
    const d = (await decodePassportLink(text))!;
    const r = db.records.find((x) => x.id === "REC-0002")!;
    expect(canonicalString(d.canonical)).toBe(canonicalString(buildCanonical(r, db.meta.instanceId)));
    expect(d.seal).toEqual(r.seal);
    expect((await verifySeal(d.canonical, d.seal)).status).toBe("valid");
    const page = passportFromSealed(d.canonical, d.seal, d.publishedAt);
    expect(page.stations.map((s) => s.state)).toEqual(["done", "done", "phase2", "done"]);
    expect(await decodePassportLink(text.slice(0, -6) + "AAAAAA")).toBeNull();
    expect(await decodePassportLink("not-a-link")).toBeNull();
    const q = QRCode.create(url, { errorCorrectionLevel: "L" });
    console.log("link length", url.length, "QR version", q.version);
    expect(q.version).toBeLessThanOrEqual(30);
  }, 30000);
});
