import path from "path";
import PDFDocument from "pdfkit";
import { signatureLines, type LetterBody, type Signer } from "@/lib/client-letter-shared";

/**
 * A client letter on the organization's letterhead (logo or name, address and phone), dated, with
 * the letter body and a signature block. White-label: no Surfdesk name anywhere, like the Impact PDF.
 * Paper colors are written out (the app's light theme).
 */
const ASSETS = path.join(process.cwd(), "assets");
const FONT = {
  display: path.join(ASSETS, "fonts/outfit-latin-400-normal.woff"),
  body: path.join(ASSETS, "fonts/inter-latin-400-normal.woff"),
  bodyMedium: path.join(ASSETS, "fonts/inter-latin-500-normal.woff"),
  bodyBold: path.join(ASSETS, "fonts/inter-latin-600-normal.woff"),
};
const C = { ink: "#141412", muted: "#6e5f4d", line: "#e2dbd0", blue: "#1c77b5" };
const M = 64;

export type LetterOrg = { name: string; address: string | null; phone: string | null; email: string | null; website: string | null; logo: Buffer | null };

export function renderClientLetter(opts: { org: LetterOrg; dateLabel: string; title: string; body: LetterBody; signer: Signer }): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: "LETTER", margin: M, info: { Title: opts.title, Author: opts.org.name } });
    const chunks: Buffer[] = [];
    doc.on("data", (c: Buffer) => chunks.push(c));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
    doc.registerFont("display", FONT.display);
    doc.registerFont("body", FONT.body);
    doc.registerFont("body-medium", FONT.bodyMedium);
    doc.registerFont("body-bold", FONT.bodyBold);
    const W = doc.page.width - M * 2;

    // Letterhead: logo (or the name), then the organization's contact line.
    let y = M;
    let drewLogo = false;
    if (opts.org.logo) {
      try {
        doc.image(opts.org.logo, M, y, { fit: [180, 52] });
        drewLogo = true;
        y += 60;
      } catch {
        drewLogo = false;
      }
    }
    if (!drewLogo) {
      doc.font("display").fontSize(20).fillColor(C.ink).text(opts.org.name, M, y, { width: W });
      y = doc.y + 4;
    } else {
      doc.font("body-medium").fontSize(10).fillColor(C.ink).text(opts.org.name, M, y, { width: W });
      y = doc.y + 2;
    }
    const contact = [opts.org.address?.replace(/\s*\n\s*/g, ", "), opts.org.phone, opts.org.email, opts.org.website].filter(Boolean).join("  ·  ");
    if (contact) {
      doc.font("body").fontSize(8.5).fillColor(C.muted).text(contact, M, y, { width: W });
      y = doc.y;
    }
    y += 12;
    doc.moveTo(M, y).lineTo(M + W, y).lineWidth(0.6).strokeColor(C.line).stroke();

    // Date and title.
    y += 26;
    doc.font("body").fontSize(10.5).fillColor(C.ink).text(opts.dateLabel, M, y, { width: W });
    y = doc.y + 18;
    doc.font("body-bold").fontSize(11).fillColor(C.ink).text(opts.title, M, y, { width: W });
    y = doc.y + 16;

    // Body.
    doc.font("body").fontSize(10.5).fillColor(C.ink).text(opts.body.salutation, M, y, { width: W });
    doc.moveDown(0.8);
    const [first, ...rest] = opts.body.paragraphs;
    if (first) {
      doc.text(first, { width: W, lineGap: 3 });
      doc.moveDown(0.8);
    }
    if (opts.body.rows.length) {
      const labelW = 120;
      for (const [label, value] of opts.body.rows) {
        const top = doc.y;
        doc.font("body-medium").fontSize(10).fillColor(C.muted).text(label, M, top, { width: labelW });
        const afterLabel = doc.y;
        doc.font("body").fontSize(10.5).fillColor(C.ink).text(value, M + labelW, top, { width: W - labelW, lineGap: 2 });
        doc.y = Math.max(doc.y, afterLabel) + 6;
      }
      doc.moveDown(0.6);
    }
    for (const p of rest) {
      doc.font("body").fontSize(10.5).fillColor(C.ink).text(p, M, doc.y, { width: W, lineGap: 3 });
      doc.moveDown(0.8);
    }

    // Signature block.
    doc.moveDown(0.6);
    doc.font("body").fontSize(10.5).fillColor(C.ink).text("Sincerely,", M, doc.y, { width: W });
    doc.moveDown(2.6);
    const lineY = doc.y;
    doc.moveTo(M, lineY).lineTo(M + 220, lineY).lineWidth(0.6).strokeColor(C.ink).stroke();
    doc.y = lineY + 6;
    const lines = signatureLines(opts.signer, opts.org.name);
    lines.forEach((l, i) => {
      doc.font(i === 0 ? "body-medium" : "body").fontSize(i === 0 ? 10.5 : 9.5).fillColor(i === 0 ? C.ink : C.muted).text(l, M, doc.y, { width: W });
    });

    doc.end();
  });
}
