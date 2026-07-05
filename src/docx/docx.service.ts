import { Injectable } from "@nestjs/common";
import * as JSZip from "jszip";
import * as fs from "fs";
import * as xml2js from "xml2js";
import { splitRunBoldNumbers } from "./processors/bold-numbers.processor";

/** Headings from structured experience (resumeExperienceType 2); bolded in Experience section only */
const STRUCTURED_EXPERIENCE_HEADINGS = new Set([
  "Technologies Used:",
  "Role:",
  "Key Achievements:",
]);

enum Section {
  NONE = "NONE",
  SUMMARY = "SUMMARY",
  EXPERIENCE = "EXPERIENCE",
}

@Injectable()
export class DocxService {
  async boldNumbersInResume(
    inputPath: string,
    outputPath: string,
  ): Promise<void> {
    const zip = new JSZip();
    const content = fs.readFileSync(inputPath);
    const docx = await zip.loadAsync(content);

    const documentFile = docx.file("word/document.xml");
    if (!documentFile) {
      throw new Error("Invalid DOCX: document.xml not found");
    }

    const documentXml = await documentFile.async("string");
    const xml = await xml2js.parseStringPromise(documentXml);

    const body = xml["w:document"]?.["w:body"]?.[0];
    if (!body) {
      throw new Error("Invalid DOCX structure");
    }

    const paragraphs = body["w:p"] || [];
    let currentSection: Section = Section.NONE;

    for (const p of paragraphs) {
      const paragraphText = this.getParagraphText(p)
        .trim()
        .toUpperCase();

      // ---- SECTION DETECTION ----
      if (paragraphText.toLowerCase().includes('summary')) {
        console.log('Found summary section');
        currentSection = Section.SUMMARY;
      }

      if (paragraphText.toLowerCase().includes("skills")) {
        currentSection = Section.NONE;
        continue;
      }

      if (paragraphText.toLowerCase().includes('experience')) {
        console.log('Found experience section');
        currentSection = Section.EXPERIENCE;
      }

      if (paragraphText.toLowerCase().includes('education')) {
        currentSection = Section.NONE;
        continue;
      }

      // ---- APPLY ONLY INSIDE TARGET SECTIONS ----
      if (
        currentSection === Section.SUMMARY ||
        currentSection === Section.EXPERIENCE
      ) {
        let runs = p["w:r"] || [];

        if (currentSection === Section.EXPERIENCE) {
          const expanded: any[] = [];
          for (const run of runs) {
            expanded.push(...this.splitRunsForStructuredHeadings(run));
          }
          runs = expanded;
          p["w:r"] = runs;
        }

        const newRuns = [];
        for (const run of runs) {
          newRuns.push(...splitRunBoldNumbers(run));
        }
        p["w:r"] = newRuns;
      }
    }

    const builder = new xml2js.Builder();
    const updatedXml = builder.buildObject(xml);
    docx.file("word/document.xml", updatedXml);

    const buffer = await docx.generateAsync({ type: "nodebuffer" });
    fs.writeFileSync(outputPath, buffer);
  }

  private getParagraphText(p: any): string {
    return (p["w:r"] || [])
      .map((r: any) => {
        const t = r["w:t"]?.[0];
        if (!t) return "";
        return typeof t === "string" ? t : t._ ?? "";
      })
      .join("");
  }

  /**
   * Bold labels for structured experience (type 2): whole run or heading prefix before a line break.
   */
  private splitRunsForStructuredHeadings(run: any): any[] {
    const textNode = run["w:t"]?.[0];
    if (textNode === undefined) {
      return [run];
    }
    const text =
      typeof textNode === "string" ? textNode : textNode._ ?? "";
    if (!text) {
      return [run];
    }

    if (STRUCTURED_EXPERIENCE_HEADINGS.has(text.trim())) {
      return [this.runWithBold(run, text)];
    }

    for (const heading of STRUCTURED_EXPERIENCE_HEADINGS) {
      if (!text.startsWith(heading)) {
        continue;
      }
      const suffix = text.slice(heading.length);
      if (suffix.length === 0 || /^\r?\n/.test(suffix)) {
        return [
          this.runWithBold(run, heading),
          ...(suffix.length > 0
            ? [this.runWithTextInheritingStyle(run, suffix, false)]
            : []),
        ];
      }
    }

    return [run];
  }

  private cloneRPr(baseRun: any): Record<string, unknown> {
    const raw = baseRun["w:rPr"]?.[0];
    return raw
      ? (JSON.parse(JSON.stringify(raw)) as Record<string, unknown>)
      : {};
  }

  private runWithBold(baseRun: any, text: string): any {
    const rPr = this.cloneRPr(baseRun);
    rPr["w:b"] = [{}];
    return { "w:rPr": [rPr], "w:t": [{ _: text }] };
  }

  private runWithTextInheritingStyle(
    baseRun: any,
    text: string,
    bold: boolean,
  ): any {
    const rPr = this.cloneRPr(baseRun);
    if (bold) {
      rPr["w:b"] = [{}];
    } else {
      delete rPr["w:b"];
    }
    const out: any = { "w:t": [{ _: text }] };
    if (Object.keys(rPr).length > 0) {
      out["w:rPr"] = [rPr];
    }
    return out;
  }

  /** Minimal valid .docx from plain text (one paragraph per line). */
  async createDocxBufferFromPlainText(text: string): Promise<Buffer> {
    const zip = new JSZip();
    const lines = text.replace(/\r\n/g, "\n").split("\n");

    const escapeXml = (s: string) =>
      s
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;");

    const paragraphXml = lines
      .map((line) => {
        if (!line.length) {
          return "<w:p/>";
        }
        return `<w:p><w:r><w:t xml:space="preserve">${escapeXml(line)}</w:t></w:r></w:p>`;
      })
      .join("");

    const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body>
    ${paragraphXml}
    <w:sectPr>
      <w:pgSz w:w="12240" w:h="15840"/>
      <w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="720" w:footer="720" w:gutter="0"/>
    </w:sectPr>
  </w:body>
</w:document>`;

    zip.file(
      "[Content_Types].xml",
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
</Types>`,
    );

    zip.file(
      "_rels/.rels",
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`,
    );

    zip.file(
      "word/_rels/document.xml.rels",
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"/>`,
    );

    zip.file("word/document.xml", documentXml);

    return zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" });
  }
}
