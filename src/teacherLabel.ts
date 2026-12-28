export function teacherLabel(text:string){
  return text.replace(/聂院士/g,"聂老师").replace(/庄院士/g,"庄老师")
    .replace(/当选院士新闻/g,"人物新闻").replace(/院士/g,"");
}
