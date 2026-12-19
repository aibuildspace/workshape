import { z } from "zod";
import type { FinanceJournalLine } from "./finance";
import type { calculatePay } from "./hris-calculations";
import { countries, currencyDigits, moneyRound } from "./hris-fields";
import { WorkflowError } from "./workflow";

export const accountLabels = {
  work:"Ordinary work", annual:"Annual leave", personal:"Personal leave", holiday:"Public holidays",
  loading:"Leave loading", employer:"Employer contribution expense", contributions:"Employer contributions payable",
  deductions:"Deductions payable", payable:"Net wages payable", bank:"Bank",
  accrual:"Leave provision expense", provision:"Annual leave provision", exchange:"Exchange differences"
};
type Component = keyof typeof accountLabels;
export const components = Object.keys(accountLabels) as Component[];
const code = z.string().trim().min(1).max(48).regex(/^[a-zA-Z0-9][a-zA-Z0-9 ./_-]*$/);
export const mappingInput = z.strictObject({
  country:z.enum(countries.map(c=>c.code)), currency:z.enum(countries.map(c=>c.currency)),
  entity:code,costCenter:code,base:z.number().int().nonnegative(),
  accounts:z.record(z.enum(components),code),
});
export type Mapping = Omit<z.infer<typeof mappingInput>,"base"> & {id:number};
export type Plan = Mapping & {rate:string};
export type Source = {country:string; currency:string; periodEnd:string; leaveOpen:number; leaveClose:number};
export type Statement = ReturnType<typeof calculatePay>;
export const rateInput = z.string().trim().regex(/^\d{1,6}(\.\d{1,8})?$/).refine(r=>Number(r)>0);

export function convertAmount(amount:number, plan:Plan) {
  const [whole,part=""] = plan.rate.split(".");
  const factor = BigInt(whole+part.padEnd(8,"0"));
  const unit = BigInt(10 ** (2-currencyDigits(plan.currency)));
  const divisor = 100000000n * unit;
  const result = Number((BigInt(Math.abs(amount))*factor + divisor/2n)/divisor*unit);
  if (!Number.isSafeInteger(result) || result>=1e14) throw new WorkflowError("Converted amount exceeds the ledger limit. Check the rate.");
  return amount<0 ? -result : result;
}

function lines(plan:Plan, amounts:[Component,number][]):FinanceJournalLine[] {
  return amounts.filter(([,amount])=>amount!==0).map(([key,amount])=>({
    account:plan.accounts[key],center:plan.costCenter,description:plan.entity+" · "+accountLabels[key],
    debit:Math.max(0,amount),credit:Math.max(0,-amount),
  }));
}

export function approvalLines(pay:Statement,source:Source,plan:Plan) {
  const earnings = {work:0,annual:0,personal:0,holiday:0,loading:0};
  for (const line of pay.lines) {
    if (!line.cents) continue;
    if (line.worked) earnings.work+=line.cents;
    else if (!line.entryId) earnings.holiday+=line.cents;
    else if (line.category==="Annual") {
      const base = line.multiplier===1 ? line.cents : Math.min(line.cents,moneyRound(line.rate*line.hours*100,pay.currency));
      earnings.annual+=base;
      earnings.loading+=line.cents-base;
    } else if (line.category==="Personal") earnings.personal+=line.cents;
    else throw new WorkflowError("Review the earnings categories in HRIS.");
  }
  const convert = (n:number)=>convertAmount(n,plan);
  const amounts:[Component,number][] = [];
  // Differences between rounded cumulative amounts allocate fractional units without changing total gross.
  let total=0;
  for (const key of Object.keys(earnings) as (keyof typeof earnings)[]) {
    amounts.push([key,convert(total+earnings[key])-convert(total)]);
    total+=earnings[key];
  }
  if (total!==pay.gross || total!==pay.net+pay.deductions || !convert(pay.net))
    throw new WorkflowError("Review the HRIS totals and exchange rate.");
  const provision = convert(source.leaveClose)-convert(source.leaveOpen);
  return lines(plan,[...amounts,["employer",convert(pay.employer)],["contributions",-convert(pay.employer)],
    ["deductions",convert(pay.net)-convert(total)],["payable",-convert(pay.net)],
    ["accrual",provision],["provision",-provision]]);
}

export function paymentLines(net:number,bank:number,plan:Plan) {
  const payable = convertAmount(net,plan);
  return lines(plan,[["payable",payable],["bank",-bank],["exchange",bank-payable]]);
}

export function reversalLines(postings:FinanceJournalLine[]) {
  return postings.map(l=>({...l,description:"Reversal · "+l.description,debit:l.credit,credit:l.debit}));
}
