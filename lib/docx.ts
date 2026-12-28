/** Makes simple Word documents, small enough to build in the browser. */

import JSZip from 'jszip';

export type DocxParagraph = { text: string; style?: 'title' | 'heading'; bold?: boolean; indent?: boolean };

export const DOCX_TYPE = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

/** Escapes text for XML and drops control characters, which Word refuses to open. */
const xml = (s: string) =>
    s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

const SIZES = { title: 36, heading: 26 }; // half points

function paragraph({ text, style, bold, indent }: DocxParagraph): string {
    const run = `${bold || style ? '<w:b/>' : ''}<w:sz w:val="${style ? SIZES[style] : 22}"/>`;
    const lines = text.split(/\r?\n/).map((line) => `<w:t xml:space="preserve">${xml(line)}</w:t>`).join('<w:br/>');
    const props = `${style ? '<w:keepNext/>' : ''}<w:spacing w:before="${style ? 200 : 0}" w:after="120"/>${indent ? '<w:ind w:left="425"/>' : ''}`;
    return `<w:p><w:pPr>${props}</w:pPr><w:r><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Calibri"/>${run}</w:rPr>${lines}</w:r></w:p>`;
}

/** The files inside a .docx, zipped. A4 with 2 cm margins. */
export function buildDocx(paragraphs: DocxParagraph[]): JSZip {
    const zip = new JSZip();
    const head = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
    zip.file('[Content_Types].xml', `${head}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>`);
    zip.file('_rels/.rels', `${head}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`);
    zip.file('word/document.xml', `${head}<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${paragraphs.map(paragraph).join('')}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134" w:header="567" w:footer="567" w:gutter="0"/></w:sectPr></w:body></w:document>`);
    return zip;
}
