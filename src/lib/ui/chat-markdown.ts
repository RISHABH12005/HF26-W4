export type ChatMarkdownBlock =
  | {kind:"heading";level:number;text:string}
  | {kind:"paragraph"|"quote";text:string}
  | {kind:"code";language:string;text:string}
  | {kind:"list";ordered:boolean;items:{text:string;indent:number;number?:number}[]}
  | {kind:"table";headers:string[];rows:string[][]}
  | {kind:"rule"};

const listPattern=/^(\s*)(?:(\d+)[.)]|[-*+])\s+(.+)$/;
const fencePattern=/^\s*(`{3,}|~{3,})([^\s]*)\s*$/;
const cells=(line:string)=>line.trim().replace(/^\||\|$/g,"").split(/(?<!\\)\|/).map(cell=>cell.trim());
const tableDivider=(line:string)=>line.includes("|")&&cells(line).every(cell=>/^:?-{3,}:?$/.test(cell));

/** A bounded, text-only Markdown parser for AI replies; never interprets HTML. */
export function parseChatMarkdown(content:string):ChatMarkdownBlock[]{
  const lines=content.replace(/\r\n?/g,"\n").split("\n");
  const blocks:ChatMarkdownBlock[]=[];
  let index=0;
  const numbering=new Map<number,number>();
  while(index<lines.length){
    const raw=lines[index], line=raw.trim();
    if(!line){index++;continue;}
    if(!raw.match(listPattern))numbering.clear();
    const fence=raw.match(fencePattern);
    if(fence){
      const body:string[]=[];index++;
      while(index<lines.length){
        const candidate=lines[index].trim();
        if(candidate.length>=fence[1].length&&candidate.split("").every(c=>c===fence[1][0])){index++;break;}
        body.push(lines[index++]);
      }
      blocks.push({kind:"code",language:fence[2],text:body.join("\n")});continue;
    }
    const heading=line.match(/^(#{1,6})\s+(.+)$/);
    if(heading){blocks.push({kind:"heading",level:heading[1].length,text:heading[2]});index++;continue;}
    if(/^(?:-{3,}|\*{3,}|_{3,})$/.test(line)){blocks.push({kind:"rule"});index++;continue;}
    if(line.includes("|")&&index+1<lines.length&&tableDivider(lines[index+1])){
      const headers=cells(line),rows:string[][]=[];index+=2;
      while(index<lines.length&&lines[index].trim()&&lines[index].includes("|")){
        rows.push(cells(lines[index++]));}
      blocks.push({kind:"table",headers,rows});continue;
    }
    const item=raw.match(listPattern);
    if(item){
      const ordered=Boolean(item[2]),items:{text:string;indent:number;number?:number}[]=[];
      while(index<lines.length){
        const next=lines[index].match(listPattern);
        if(!next||Boolean(next[2])!==ordered)break;
        const indent=Math.min(4,Math.floor(next[1].replace(/\t/g,"  ").length/2));
        let number:number|undefined;
        if(ordered){
          const explicit=Number(next[2]);
          number=explicit===1&&numbering.has(indent)?numbering.get(indent)!+1:explicit;
          numbering.set(indent,number);
          for(const depth of numbering.keys())if(depth>indent)numbering.delete(depth);
        }
        items.push({text:next[3],indent,number});
        index++;
        if(!lines[index]?.trim()&&lines[index+1]?.match(listPattern)&&Boolean(lines[index+1].match(listPattern)?.[2])===ordered)index++;
      }
      blocks.push({kind:"list",ordered,items});continue;
    }
    if(line.startsWith(">")){
      const quote:string[]=[];
      while(index<lines.length&&lines[index].trim().startsWith(">"))quote.push(lines[index++].trim().replace(/^>\s?/,""));
      blocks.push({kind:"quote",text:quote.join("\n")});continue;
    }
    const paragraph=[line];index++;
    while(index<lines.length&&lines[index].trim()&&!lines[index].match(listPattern)&&!lines[index].match(fencePattern)&&!/^\s*(?:#{1,6}\s|>|-{3,}$|\*{3,}$|_{3,}$)/.test(lines[index])&&!(lines[index].includes("|")&&index+1<lines.length&&tableDivider(lines[index+1]))){
      paragraph.push(lines[index++].trim());
    }
    blocks.push({kind:"paragraph",text:paragraph.join("\n")});
  }
  return blocks;
}
