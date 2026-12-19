import ExcelJS from "exceljs";
import pdf from "pdfmake";
import fonts from "pdfmake/fonts/Roboto.js";
import type { TableCell } from "pdfmake/interfaces";
import type { Actor } from "./accounts";
import { formatLedgerAmount } from "./finance-ledger-types";
import { useBrowserPdf } from "./finance-report-fields";
import { financialReport, type FinancialReport } from "./finance-reports";
import { WorkflowError } from "./workflow";

pdf.addFonts(fonts);
pdf.setUrlAccessPolicy(() => false);
pdf.setLocalAccessPolicy(path => Object.values(fonts.Roboto).includes(path));

const ink = "183B38", accent = "12655C", light = "E5F1ED", white = "FFFFFF";
function style(kind: string) {
  return kind === "result" ? [accent,white] : kind === "line" ? [white,ink] : [light,ink];
}
async function spreadsheet(r: FinancialReport) {
  const book = new ExcelJS.Workbook();
  const sheet = book.addWorksheet(r.page ? "Executive dashboard" : r.title, {
    views:[{state:"frozen",ySplit:5,xSplit:1,showGridLines:false}],
    pageSetup:{paperSize:9,orientation:"landscape",fitToPage:true,fitToWidth:1,fitToHeight:0,printTitlesRow:"1:5"},
  });
  const width = r.columns.length+1;
  sheet.getColumn(1).width = 47;
  for (let i=2;i<=width;i++) sheet.getColumn(i).width=23;
  for (const [i,value] of [r.title,r.scope,r.note].entries()) {
    sheet.mergeCells(i+1,1,i+1,width);
    const cell = sheet.getCell(i+1,1);
    cell.value = value;
    cell.font = {bold:i === 0,size:i ? 10 : 17,color:{argb:"FF"+(i ? ink : white)}};
    cell.fill = {type:"pattern",pattern:"solid",fgColor:{argb:"FF"+(i ? light : ink)}};
    cell.alignment = {vertical:"middle",wrapText:true,indent:1};
    sheet.getRow(i+1).height = i === 1 ? 55 : 36;
  }
  sheet.getRow(4).height = 7;
  const header = sheet.addRow([r.rowHeading,...r.columns]);
  header.height=24;
  header.eachCell((cell,col) => {
    cell.font={bold:true,color:{argb:"FF"+white}};
    cell.fill={type:"pattern",pattern:"solid",fgColor:{argb:"FF"+ink}};
    cell.alignment={horizontal:col===1?"left":"right",vertical:"middle",indent:1};
  });
  for (const line of r.rows) {
    // A fixed snapshot of the reviewed amounts. Never treat ledger text as a formula.
    if (line.values.some(n => n!==null && Math.abs(n) >= 1e15)) throw new WorkflowError("These amounts exceed Excel precision. Use PDF instead.");
    const row = sheet.addRow([line.label,...line.values.map(n => n===null ? "—" : n/100)]);
    const [background,color] = style(line.kind);
    row.height = 19*Math.max(1,Math.ceil(line.label.length/(35-line.depth*3)));
    row.eachCell((cell,col) => {
      cell.font={size:10,bold:line.kind!=="line",color:{argb:"FF"+color}};
      cell.fill={type:"pattern",pattern:"solid",fgColor:{argb:"FF"+background}};
      cell.alignment={vertical:"middle",horizontal:col===1?"left":"right",indent:col===1?line.depth+1:1,wrapText:col===1};
      if (col!==1) cell.numFmt='#,##0.00;[Red](#,##0.00);0.00';
    });
  }
  return new Uint8Array(await book.xlsx.writeBuffer());
}

async function document(r: FinancialReport) {
  if (useBrowserPdf(r.scope,r.rows)) throw new WorkflowError("Use Print to PDF to preserve these characters.");
  const head = [r.rowHeading,...r.columns].map((text,i):TableCell =>
    ({text,bold:true,alignment:i?"right":"left",fillColor:"#"+ink,color:"#fff",margin:[3,4]}));
  const body = r.rows.map(row => {
    const [background,color] = style(row.kind);
    return [row.label,...row.values.map(formatLedgerAmount)].map((text,i):TableCell => ({
      text, bold:row.kind!=="line", alignment:i?"right":"left", fillColor:"#"+background,color:"#"+color,
      margin:[3+(i?0:row.depth*10),3,3,3], noWrap:i>0,
    }));
  });
  const wide = r.columns.length>2;
  return new Uint8Array(await pdf.createPdf({
    info:{title:r.title},pageSize:"A4",pageOrientation:wide?"landscape":"portrait",pageMargins:[32,36,32,42],
    defaultStyle:{fontSize:wide?8:10,color:"#"+ink},
    footer:(page,count) => ({text:`${r.title}    /    ${r.period}                                          ${page} of ${count}`,
      alignment:"right",margin:[32,10,32,0],fontSize:8}),
    content:[
      {text:"DAYWIDE    /    FINANCE",color:"#"+accent,bold:true,fontSize:9,characterSpacing:1},
      {text:r.title,bold:true,fontSize:22,margin:[0,6,0,3]},
      {text:r.scope,fontSize:10,margin:[0,0,0,14]},
      {table:{headerRows:1,dontBreakRows:true,widths:["*",...r.columns.map(()=>"auto" as const)],body:[head,...body]},
        layout:{hLineWidth:()=>0.4,vLineWidth:()=>0,hLineColor:()=>"#DBE4E1",paddingLeft:()=>5,paddingRight:()=>5}},
      {text:r.note,fontSize:9,margin:[0,12,0,0]},
    ],
  }).getBuffer());
}

export async function exportFinancialReport(actor: Actor, id: string, query: unknown, format: string) {
  const r = financialReport(actor,id,query);
  if (r.trend && r.page?.layout.blocks.includes("trend")) {
    r.rows.push({label:"Monthly expenses",kind:"total",depth:0,values:[null,null,null]});
    for (const month of r.trend.slice(-Number(r.page.layout.months))) {
      const status = month.missing.length ? "Classification needed" : month.signed ? "Signed" : "Open";
      r.rows.push({label:month.period+" · "+status,kind:"line",depth:0,values:month.values});
    }
  }
  if (r.issues.length) throw new WorkflowError("Resolve the report warnings before exporting.",409);
  if (format !== "xlsx" && format !== "pdf") throw new WorkflowError("Choose Excel or PDF.",400);
  return {
    filename:`${r.report}${r.breakdown ? "-"+r.breakdown : ""}-${r.start}-${r.period}-v${r.revision}.${format}`,
    type:format==="xlsx" ? "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" : "application/pdf",
    bytes:format==="xlsx" ? await spreadsheet(r) : await document(r),
  };
}
