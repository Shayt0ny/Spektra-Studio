// The paper's measured filter packs stay in one resource. Half grades are
// interpolated printing settings, never new material response curves.
import data from '../../../engine/resources_product/paper_grades.json';

export const SILVER_PAPER='ilford_multigrade_iv_rc';
export const PAPER_GRADES=[-1,0,.5,1,1.5,2,2.5,3,3.5,4,4.5,5] as const;
export interface PaperGradePack {magenta:number;yellow:number;exposure:number}
export function normalizePaperGrade(value:unknown):number {
  if(typeof value!=='number'||!Number.isFinite(value))return 2;
  const rounded=Math.max(-1,Math.min(5,Math.round(value*2)/2));
  return rounded<0?-1:rounded;
}
export function paperGradeLabel(value:number):string{return value===-1?'00':String(value);}
export function paperGradePack(value:unknown):PaperGradePack {
  const grade=normalizePaperGrade(value),lower=Math.floor(grade),upper=Math.ceil(grade);
  const row=(g:number)=>data.grades[(g===-1?'00':String(g)) as keyof typeof data.grades];
  const a=row(lower),b=row(upper),t=grade-lower;
  return {magenta:a.m_filter_neutral+(b.m_filter_neutral-a.m_filter_neutral)*t,
    yellow:a.y_filter_neutral+(b.y_filter_neutral-a.y_filter_neutral)*t,
    exposure:a.print_exposure+(b.print_exposure-a.print_exposure)*t};
}
