import {createParser} from 'eventsource-parser';
import {V2PayloadError, type StreamMetrics} from './v2-model-response';

type Schema = {type:string; required?:string[]; properties?:Record<string,Schema>; enum?:unknown[];
  items?:Schema; minItems?:number; maxItems?:number; propertyOrdering?:string[]};

export function strictResponseSchema(schema:Schema, optional=false):Record<string,unknown> {
  const {properties,items,required,propertyOrdering:_,type, ...rules}=schema;
  const kind=type.toLowerCase();
  const result:Record<string,unknown>={...rules,type:optional?[kind,'null']:kind};
  if (optional && schema.enum) result.enum=[...schema.enum,null];
  if (kind==='object') {
    if (!properties) throw Error('blueprint_astra_schema_invalid');
    result.additionalProperties=false;
    result.required=Object.keys(properties);
    result.properties=Object.fromEntries(Object.entries(properties).map(([k,s])=>[k,strictResponseSchema(s,!required?.includes(k))]));
  }
  if (items) result.items=strictResponseSchema(items);
  return result;
}

// Decode only the nulls introduced for optional properties. Missing keys, unknown keys and required nulls fail.
export function normalizeAstra(value:unknown, schema:Schema):unknown {
  const reject=():never=>{throw new V2PayloadError('blueprint_astra_schema_invalid');};
  if (schema.type==='OBJECT') {
    const props=schema.properties;
    if (!props || !value || typeof value!=='object' || Array.isArray(value) || Object.keys(value).length!==Object.keys(props).length) return reject();
    const fields:[string,unknown][]=[];
    for (const [key,child] of Object.entries(props)) {
      if (!Object.hasOwn(value,key)) return reject();
      const v=(value as Record<string,unknown>)[key];
      if (v===null && !schema.required?.includes(key)) continue;
      fields.push([key,normalizeAstra(v,child)]);
    }
    return Object.fromEntries(fields);
  }
  if (schema.type==='ARRAY') {
    const item=schema.items;
    if (!item || !Array.isArray(value) || value.length<(schema.minItems??0) || value.length>(schema.maxItems??Infinity)) return reject();
    return value.map(v=>normalizeAstra(v,item));
  }
  if (schema.enum && !schema.enum.includes(value)) return reject();
  if (schema.type==='INTEGER' && Number.isSafeInteger(value) || schema.type==='NUMBER' && Number.isFinite(value)
    || schema.type==='STRING' && typeof value==='string' || schema.type==='BOOLEAN' && typeof value==='boolean') return value;
  return reject();
}

type Part={text:string}|{inlineData:{mimeType:string;data:string}};
export function astraResponsesBody(model:string,stage:string,instructions:string,parts:Part[],schema:unknown) {
  const content=parts.map(part=>'text' in part ? {type:'input_text',text:part.text}
    : {type:'input_image',image_url:`data:${part.inlineData.mimeType};base64,${part.inlineData.data}`});
  return JSON.stringify({model,instructions,stream:true,store:false,input:[{role:'user',content}],
    text:{format:{type:'json_schema',name:stage,strict:true,schema:strictResponseSchema(schema as Schema)}}});
}

type Output={type:string;status?:string;role?:string;content?:{type:string;text?:string}[]};
type Event={type:string;delta?:string;text?:string;sequence_number?:number;
  response?:{status:string;model:string;output:Output[]}};

export async function readAstraResponse(response:Response,signal:AbortSignal,onBytes:()=>void,onFirstText:()=>void,
  onModel:(model:string)=>void,schema:unknown,metrics:StreamMetrics) {
  const incomplete=():never=>{throw new V2PayloadError('blueprint_response_incomplete');};
  if (!response.body) return incomplete();
  let text='';
  let doneText=false;
  let complete=false;
  let sequence:number|undefined;
  function invalid(location:'model_text'|'sse_packet'):never {
    metrics.parseLocation=location;
    const error=new V2PayloadError('blueprint_response_invalid_json');
    Object.assign(error.diagnostic,metrics);
    throw error;
  }
  const parser=createParser({onEvent({data}) {
    if (data==='[DONE]' && complete) return;
    if (complete) incomplete();
    metrics.sseEventCount++;
    let event:Event;
    try {event=JSON.parse(data);} catch {invalid('sse_packet');}
    if (!event || typeof event.type!=='string') invalid('sse_packet');
    if (event.sequence_number!==undefined) {
      if (!Number.isSafeInteger(event.sequence_number) || sequence!==undefined && event.sequence_number!==sequence+1) incomplete();
      sequence=event.sequence_number;
    }
    if (event.response && typeof event.response.model==='string') onModel(event.response.model);
    if (event.type==='response.output_text.delta') {
      if (doneText || typeof event.delta!=='string') return incomplete();
      if (!text && event.delta) onFirstText();
      text+=event.delta;
      metrics.textBytes+=Buffer.byteLength(event.delta);
      if (metrics.startsWithBrace===null) {
        const first=/[^ \r\n\t]/.exec(event.delta);
        if (first) {
          metrics.firstCharCode=event.delta.codePointAt(first.index);
          metrics.startsWithBrace=first[0]==='{';
        }
        if (metrics.startsWithBrace===false) invalid('model_text');
      }
    } else if (event.type==='response.output_text.done') {
      if (doneText || event.text!==text) incomplete();
      doneText=true;
    } else if (event.type==='response.completed') {
      const result=event.response;
      if (!text || result?.status!=='completed' || !Array.isArray(result.output)) return incomplete();
      const messages=result.output.filter(x=>x.type!=='reasoning');
      const [msg]=messages;
      if (messages.length!==1 || msg.type!=='message' || msg.status && msg.status!=='completed' || msg.role && msg.role!=='assistant'
          || msg.content?.length!==1 || msg.content[0].type!=='output_text' || msg.content[0].text!==text) incomplete();
      metrics.finishReason='COMPLETED';
      complete=true;
    } else if (['error','response.failed','response.incomplete','response.cancelled'].includes(event.type)
      || event.type.startsWith('response.refusal.') || event.type.includes('function_call')) incomplete();
  }});
  const reader=response.body.getReader();
  const cancel=()=>{void reader.cancel().catch(()=>{});};
  signal.addEventListener('abort',cancel,{once:true});
  try {
    const decoder=new TextDecoder('utf-8',{fatal:true});
    signal.throwIfAborted();
    while (!complete) {
      const chunk=await reader.read();
      signal.throwIfAborted();
      if (chunk.done) {
        parser.feed(decoder.decode()+'\n\n');
        if (!complete) incomplete();
        break;
      }
      if (chunk.value.length) onBytes();
      parser.feed(decoder.decode(chunk.value,{stream:true}));
    }
    let raw:unknown;
    try {raw=JSON.parse(text);} catch {invalid('model_text');}
    return normalizeAstra(raw,schema as Schema);
  } finally {
    signal.removeEventListener('abort',cancel);
    cancel();
    reader.releaseLock();
  }
}
