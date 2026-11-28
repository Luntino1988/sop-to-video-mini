export async function POST(request) {
  let pdf;
  try {
    const file = (await request.formData()).get("file");
    if (!file || typeof file === "string" || file.size > 4 * 1024 * 1024) throw new Error();
    let value;
    if (/\.(txt|md)$/i.test(file.name)) value = await file.text();
    else if (/\.docx$/i.test(file.name)) {
      const {extractRawText} = await import("mammoth");
      value = (await extractRawText({buffer: Buffer.from(await file.arrayBuffer())})).value;
    } else if (/\.pdf$/i.test(file.name)) {
      const {PDFParse} = await import("pdf-parse");
      pdf = new PDFParse({data: new Uint8Array(await file.arrayBuffer())});
      value = (await pdf.getText()).text;
    } else throw new Error();
    if (!value.trim() || value.length > 16000) throw new Error();
    return Response.json({value: value.trim()});
  } catch {
    return Response.json({error: "Use a readable TXT, Markdown, DOCX or text PDF under 4 MB and 16,000 characters."}, {status: 400});
  } finally {
    await pdf?.destroy();
  }
}
