export type OcrProposalLine={page:number;number:number;text:string;values:Record<string,string[]>};
export type OcrProposalHint={value:unknown;page?:unknown};
export type OcrProposal={field:string;value:string;companyPresent:boolean;sources:{line:OcrProposalLine;index:number;value:string}[]};
export function reviewableOcrProposals(fields:string[],hints:Record<string,OcrProposalHint>|undefined,lines:OcrProposalLine[],choices:(line:OcrProposalLine,field:string)=>{value:string;index:number}[],companyCui?:string):OcrProposal[];
