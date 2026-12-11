// Named values shared across story entrances. Event-local expression values
// live in the active story execution only, outside the save model.
import { isStoryReference, type StoryValue } from "./fields.ts";
import { STORY_EVENT_NAMES } from "../../data/story/event_names.ts";
import { STORY_VALUE_NAMES_UW2 } from "../../data/story/value_names_uw2.ts";
import { STORY_VALUE_NAMES_GAIDEN } from "../../data/story/value_names_gaiden.ts";
export interface StoryProgress {
  values: Record<string,StoryValue>;
  flags: Record<string,boolean>;
}
export type StoryScope = "common"|"hero";
const VALUE_NAMES = {
  common:new Set<string>([...STORY_VALUE_NAMES_UW2.common,...STORY_VALUE_NAMES_GAIDEN.common]),
  hero:new Set<string>([...STORY_VALUE_NAMES_UW2.hero,...STORY_VALUE_NAMES_GAIDEN.hero])
};
const FLAG_NAMES = {common:new Set<string>(STORY_EVENT_NAMES.common),hero:new Set<string>(STORY_EVENT_NAMES.hero)};
export function createStoryProgress(): StoryProgress {return {values:{},flags:{}};}
export function readStoryValue(progress:StoryProgress,name:string):StoryValue {return Object.hasOwn(progress.values,name)?progress.values[name]:0;}
export function writeStoryValue(progress:StoryProgress,name:string,value:StoryValue):void {
  if(value===0)delete progress.values[name];else progress.values[name]=value;
}
export function readStoryFlag(progress:StoryProgress,name:string):boolean{return progress.flags[name]===true;}
export function writeStoryFlag(progress:StoryProgress,name:string,value:boolean):void {
  if(value)progress.flags[name]=true;else delete progress.flags[name];
}
export function clearChapterFlags(progress:StoryProgress):void{
  for(const name of Object.keys(progress.flags))if(name.startsWith("chapter."))delete progress.flags[name];
}
export function copyStoryDictionary(target:Record<string,unknown>,source:unknown,scope:StoryScope,kind:"values"|"flags"):void {
  if(!source||typeof source!=="object"||Array.isArray(source))throw Error("Invalid story progress "+scope+"."+kind);
  const names=kind==="values"?VALUE_NAMES[scope]:FLAG_NAMES[scope];
  const entries=Object.entries(source);
  for(const [name,value] of entries){
    if(!names.has(name)|| (kind==="flags"?value!==true:!((typeof value==="number"&&Number.isInteger(value)&&value!==0)||isStoryReference(value))))
      throw Error("Invalid story progress field "+scope+"."+name);
  }
  for(const name of Object.keys(target))delete target[name];
  for(const [name,value] of entries)target[name]=typeof value==="object"?{...value as object}:value;
}
