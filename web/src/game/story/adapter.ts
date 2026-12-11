// game/story/adapter.ts — 剧本读写游戏数据的入口。字段定义见 model/story/fields.ts。
import { nameItems } from "../../data/name_items.ts";
import { colonyEntry } from "../list_rows.ts";
import { heroFleet, WorldConst } from "../../model/world_helpers.ts";
import { storyField, storyReference, type StoryReference, STORY_NONE } from "../../model/story/fields.ts";
import { writeStoryValue, type StoryProgress } from "../../model/story/progress.ts";

export interface StoryEnv {
  readonly scope: "hero"|"common";
  readonly portMax: number;
  readonly addTime: boolean;
}
/** 公共剧本 story0（行会委托等）与主角剧本 story1..6 / 外传 story1..2 */
export const ENV_COMMON: StoryEnv = { scope:"common", portMax:WorldConst.TOTAL_PORTS, addTime:false };
export const ENV_HERO: StoryEnv = { scope:"hero", portMax:WorldConst.NORMAL_PORTS, addTime:true };

type Row = Record<string, any>;
export class StoryStateAccess {
  readonly c:any;
  readonly onTodo:(msg:string)=>void;
  // goodsText / colonyText 不是世界数据：选中时把对应的名字和说明读到这里
  private goodsName="";
  private colony={name:"",description:""};
  constructor(ctx:any,onTodo:(msg:string)=>void){this.c=ctx;this.onTodo=onTodo;}
  get st(){return this.c.state;}
  get isGaiden():boolean{return this.st?.campaign==="gaiden";}
  progress(env:StoryEnv):StoryProgress{return this.st.session.runtime.story[env.scope];}
  clearEvent(env:StoryEnv):void{writeStoryValue(this.progress(env),"eventHandled",0);}
  getChapter(env:StoryEnv):{chap:number;sec:number}{const g=this.st.session.globals;return env.scope==="hero"?{chap:g.heroChap,sec:g.heroSec}:{chap:g.commonChap,sec:g.commonSec};}
  setChapter(env:StoryEnv,chap:number,sec:number):void{const g=this.st.session.globals;if(env.scope==="hero"){g.heroChap=chap;g.heroSec=sec;}else{g.commonChap=chap;g.commonSec=sec;}}
  select(table:string,index:number,field:string):StoryReference{
    if(table==="globals"||table==="party")index=0;
    // heroShip 0..9 是主角舰队的船位，10 起是船坞
    if(table==="heroShip"){
      if(index<10){field="ships["+index+"]."+field;index=heroFleet(this.st.model).id;table="fleets";}
      else{table="dockSlots";index-=10;}
    }
    if(table==="goodsText"){this.goodsNameRead(index);index=0;}
    if(table==="colonyText"){this.colonyRead(index);index=0;}
    return storyReference(table,index,field);
  }
  private row(ref:StoryReference):Row|undefined {
    if(ref.table==="globals")return this.st.session.globals;
    if(ref.table==="party")return this.st.session.party;
    return this.st.records[ref.table]?.[ref.index];
  }
  private cell(ref:StoryReference):{row:Row,key:string}|undefined {
    let row=this.row(ref);
    const tokens=ref.field.match(/\w+/g)??[];
    for(const token of tokens.slice(0,-1)){row=row?.[token];}
    return row?{row,key:tokens[tokens.length-1]}:undefined;
  }
  private numberCell(ref: StoryReference): { cell: {row: Row; key: string}; max: number; id: boolean } {
    const leaf = storyField(ref.table, ref.field), id = leaf === "id";
    if (typeof leaf !== "number" && !id) throw Error("Not a numeric story field: " + JSON.stringify(ref));
    const max = id ? STORY_NONE : leaf as number;
    const cell = this.cell(ref), v = cell?.row[cell.key];
    if (!cell || !(typeof v === "number" || (id && v === null))) {
      this.onTodo("Invalid named story field " + JSON.stringify(ref));
      return {cell: {row: {value: 0}, key: "value"}, max, id: false};
    }
    return {cell, max, id};
  }
  readProperty(ref: StoryReference): number {
    if (ref.table === "gaidenNames") {
      const part = ref.field === "familyNameIdx" ? 1 : 0;
      return this.st.session.runtime.gaiden.personNameIndices[ref.index * 2 + part] ?? 0;
    }
    const {cell, max, id} = this.numberCell(ref);
    const v = cell.row[cell.key];
    return id && v === null ? STORY_NONE : Number(v) & max;
  }
  writeProperty(ref: StoryReference, value: number): void {
    if (ref.table === "gaidenNames") {
      // 改姓名编号时同步人物的姓名
      const family=ref.field==="familyNameIdx",part=family?1:0;
      this.st.session.runtime.gaiden.personNameIndices[ref.index*2+part]=value;
      const person=this.st.records.persons[ref.index],names=this.c.gaidenAssets?.scriptNames?.persons;
      if(person&&names){
        const entry=names[value];
        person[family?"familyName":"givenName"]=entry?(family?entry.family:entry.given):"";
      }
      return;
    }
    const {cell, max, id} = this.numberCell(ref);
    const v = value & max;
    cell.row[cell.key] = id && v === STORY_NONE ? null : v;
  }
  readGoodsNameReference(ref: StoryReference): StoryReference {
    if (ref.table !== "goodsPointer" || ref.field !== "name") throw Error("Invalid goods name selector");
    this.goodsNameRead(ref.index);
    return storyReference("goodsText", 0, "name");
  }
  readString(ref:StoryReference):string{
    if(storyField(ref.table,ref.field)!=="text")throw Error("Not a story text field: "+JSON.stringify(ref));
    if(ref.table==="goodsText")return this.goodsName;
    if(ref.table==="colonyText")return ref.field==="description"?this.colony.description:this.colony.name;
    const cell=this.cell(ref);
    return String(cell?.row[cell.key]??"").trim();
  }
  writeString(ref:StoryReference,text:string):void{
    const cell=this.cell(ref);
    if(storyField(ref.table,ref.field)!=="text"||!cell||ref.table==="goodsText"||ref.table==="colonyText")throw Error("Not a writable story text field: "+JSON.stringify(ref));
    cell.row[cell.key]=text;
  }
  colonyRead(i:number):void{
    const e=colonyEntry(this.c,i);
    this.colony={name:e.name,description:e.description};
  }
  goodsNameRead(i:number):void{
    this.goodsName=this.isGaiden?this.c.gaidenAssets?.scriptNames?.goods[i]??"":nameItems(this.c,"goods")[i]??"";
  }
}
