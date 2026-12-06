export type OcrProposalLine={page:number;number:number;text:string;values:Record<string,string[]>};
export type OcrProposalHint={value:unknown;page?:unknown;state?:string};
export type OcrProposal={field:string;value:string;companyPresent:boolean;sources:{line:OcrProposalLine;index:number;value:string}[];batchSafe:boolean};
export function equivalentOcrValue(field:string,left:unknown,right:unknown,currency?:string):boolean;
export function reviewableOcrProposals(fields:string[],hints:Record<string,OcrProposalHint>|undefined,lines:OcrProposalLine[],choices:(line:OcrProposalLine,field:string)=>{value:string;index:number}[],companyCui?:string,currency?:string):OcrProposal[];
export function selectBatchProposals(proposals:OcrProposal[],mapped:(field:string)=>boolean,allowed:(proposal:OcrProposal)=>boolean):OcrProposal[];
