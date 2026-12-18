/** Visual pet growth is independent of the match scoring and derived from actual marked food. */
export const CHUTIK_GROWTH_TARGET=15;
export function chutikGrowth(board: readonly (readonly number[])[]) {
  const portions=board.reduce((total,row)=>total+row.length,0);
  const stage=portions>=15?3:portions>=9?2:portions>=4?1:0;
  const labels=["Малыш","Подрастает","Крепыш","Большой чутик"] as const;
  return {portions,stage,label:labels[stage],progress:Math.min(1,portions/CHUTIK_GROWTH_TARGET),scale:.60+.40*Math.min(1,portions/CHUTIK_GROWTH_TARGET)};
}
