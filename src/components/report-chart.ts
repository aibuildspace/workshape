import { init, use, type ComposeOption } from "echarts/core";
import { BarChart, LineChart, PieChart, ScatterChart, TreemapChart, type ScatterSeriesOption, type TreemapSeriesOption, type BarSeriesOption, type LineSeriesOption, type PieSeriesOption } from "echarts/charts";
import { GridComponent, TooltipComponent, LegendComponent, DataZoomComponent,
  type GridComponentOption, type TooltipComponentOption, type LegendComponentOption, type DataZoomComponentOption } from "echarts/components";
import { SVGRenderer } from "echarts/renderers";
import type { ReportResult } from "@/lib/report-data";
import type { ReportDefinition } from "@/lib/report-fields";

use([BarChart,LineChart,PieChart,ScatterChart,TreemapChart,GridComponent,TooltipComponent,LegendComponent,DataZoomComponent,SVGRenderer]);
type ChartOption=ComposeOption<BarSeriesOption|LineSeriesOption|PieSeriesOption|TreemapSeriesOption|ScatterSeriesOption|GridComponentOption|
  TooltipComponentOption|LegendComponentOption|DataZoomComponentOption>;
type Display=ReportDefinition["display"];
const ink="#304359", blue="#235c85", amber="#b66a17", berry="#ab4157", teal="#147a77";
const palette=[blue,teal,"#5b608e","#975617","#30738c",berry,"#4b7059","#5a4e74","#876449","#465e70"];
function barFill(horizontal:boolean) {
  return {type:"linear" as const,x:0,y:0,x2:horizontal ? 1 : 0,y2:horizontal ? 0 : 1,
    colorStops:[{offset:0,color:horizontal ? "#204f79" : "#3478a1"},{offset:1,color:horizontal ? "#3478a1" : "#204f79"}]};
}
const compact=new Intl.NumberFormat("en-AU",{notation:"compact",maximumFractionDigits:1});
const barValue=new Intl.NumberFormat("en-AU",{maximumFractionDigits:2});
const amount=new Intl.NumberFormat("en-AU",{minimumFractionDigits:2,maximumFractionDigits:2});

// Treemaps can reorder nodes, and scatter plots omit groups without a pair.
function reportIndex(display:Display,rows:ReportResult["rows"],point:{name:string;dataIndex:number}) {
  return display==="treemap" || display==="scatter" ? rows.findIndex(row=>row.name===point.name) : point.dataIndex;
}

function chartOptions(data:ReportResult,display:Display,width:number,highlight?:string):ChartOption {
  const {rows,columns,index}=data;
  const small=width<480;
  const cash=columns.length>1;
  const horizontal=display==="bars" || display==="dots";
  const combo=display==="combo";
  const compare=display==="compare" || combo;
  const circle=display==="donut" || display==="pie";
  const itemTooltip=circle || display==="treemap" || display==="scatter";
  const names=rows.map(row=>row.name);
  const money=(v:number)=>cash ? v/100 : v;
  const format=(v:number|null)=>v===null ? "—" : cash ? amount.format(v/100) : v.toLocaleString("en-AU");
  const accent=cash && index===1 ? amber : blue;
  const base:ChartOption={
    animation:false, color:palette, textStyle:{fontFamily:"system-ui, sans-serif",color:ink},
    tooltip:{
      trigger:itemTooltip ? "item" : "axis",renderMode:"richText",confine:true,
      backgroundColor:"#11233e",borderWidth:0,padding:[10,13],textStyle:{color:"#fff",fontSize:13,lineHeight:21},
      axisPointer:{type:display==="line" || display==="area" ? "line" : "shadow",lineStyle:{color:"#7796ce"},shadowStyle:{color:"#235c850c"}},
      formatter:params=>{
        const point=Array.isArray(params) ? params[0] : params;
        const row=point && rows[reportIndex(display,rows,point)];
        if (!row) return "";
        const title=row.name.replace(/[{}]/g,"").replace(/(.{26})/gu,"$1\n").trim();
        return [title,...columns.map((c,i)=>c+"   "+format(row.values[i])),
          ...(circle || display==="treemap" ? [(100*row.count/data.totals[0]!).toFixed(1)+"% of records"] : [])].join("\n");
      },
    },
  };
  if (display==="treemap") {
    return {...base,series:[{
      type:"treemap",roam:false,nodeClick:false,breadcrumb:{show:false},visibleMin:0,
      left:0,right:0,top:0,bottom:0,itemStyle:{gapWidth:4,borderWidth:1,borderRadius:4,borderColor:"#fff"},
      label:{show:true,position:"insideTopLeft",padding:small ? 6 : 13,color:"#fff",fontSize:small ? 12 : 14,fontWeight:500,lineHeight:22,
        rich:{value:{fontSize:small ? 16 : 23,fontWeight:600,color:"#fff",lineHeight:32}},
        formatter:point=>point.name.replace(/[{}]/g,"")+"\n{value|"+Number(point.value).toLocaleString("en-AU")+"}"},
      data:rows.map((row,i)=>({name:row.name,value:row.count,itemStyle:{color:palette[i%palette.length]}})),
    }]};
  }
  if (circle) {
    return {...base,
      legend:{type:"scroll",bottom:0,left:"center",width:"95%",selectedMode:false,
        icon:"circle",itemGap:16,itemWidth:10,itemHeight:10,textStyle:{width:small?85:150,overflow:"truncate"}},
      series:[{type:"pie",radius:[display==="pie" ? 0 : "43%","76%"],center:["50%","44%"],
        label:{position:"inside",color:"#fff",fontWeight:650,fontSize:small ? 11 : 13,
          formatter:p=>(p.percent ?? 0)>=10 ? Math.round(p.percent!)+"%" : ""},
        itemStyle:{borderColor:"#fff",borderWidth:2,borderRadius:4},
        emphasis:{scaleSize:5},data:rows.map(row=>({name:row.name,value:row.count}))}],
    };
  }
  const visible=horizontal ? 8 : small ? 4 : 8;
  const negative=rows.some(row=>(row.values[index] ?? 0)<0);
  const showValues=display==="bars" || display==="columns";
  const valueSpace=cash ? 60 : 42;
  function valueLabel(value:number) {
    const text=barValue.format(value);
    return text.length<=(cash ? 7 : 5) ? text : compact.format(value);
  }
  const zoom=rows.length>visible;
  const focus=highlight && rows.length>1 ? names.indexOf(highlight) : -1;
  const start=Math.max(0,focus-visible+1);
  const slot=Math.max(30,(width-68)/Math.min(visible,rows.length)-10);
  const wrap=!horizontal && slot>=88;
  const categoryLabel=(name:string)=>{
    if (wrap) return name.replace(" · ","\n");
    if (data.definition.group==="centre" && (small || !horizontal)) return name.split(" · ")[0];
    return name;
  };
  const rotate=!horizontal && !wrap && names.some(name=>categoryLabel(name).length*7>slot);
  const categories={
    type:"category" as const,data:names,inverse:horizontal,
    axisTick:{show:false},axisLine:{onZero:false,lineStyle:{color:"#d7e0e6"}},
    axisLabel:{color:ink,fontSize:small ? 11 : 12,fontWeight:500 as const,interval:0,margin:12,rotate:rotate ? 32 : 0,
      formatter:categoryLabel,lineHeight:17,
      width:horizontal ? (small ? 84 : 145) : (rotate ? (small ? 66 : 115) : slot),overflow:"truncate" as const,hideOverlap:true},
  };
  const numbers={
    type:"value" as const,minInterval:cash ? 0.01 : 1,splitNumber:small ? 3 : 5,
    axisLabel:{color:"#5b6d85",fontSize:small ? 11 : 12,margin:10,formatter:(n:number)=>compact.format(n),hideOverlap:true},
    splitLine:{lineStyle:{color:"#e6ebf0"}},
  };
  if (display==="scatter") {
    const points=rows.flatMap(({name,values:[actual,budget]})=>actual===null || budget===null ? [] :
      [{name,value:[money(budget),money(actual)]}]);
    const [low,high]=points.reduce(([min,max],{value:[x,y]})=>[Math.min(min,x,y),Math.max(max,x,y)],[0,0]);
    return {...base,grid:{top:16,bottom:48,left:72,right:24},
      xAxis:{...numbers,name:"Budget",nameLocation:"middle",nameGap:28,axisLine:{onZero:false}},
      yAxis:{...numbers,name:"Actual",nameLocation:"middle",nameGap:49,axisLine:{onZero:false}},
      series:[{type:"scatter",symbolSize:17,itemStyle:{color:blue,opacity:0.87,borderColor:"#fff",borderWidth:2},
        emphasis:{scale:1.3,itemStyle:{color:teal}},
        data:points},
        {type:"line",silent:true,symbol:"none",z:1,lineStyle:{type:"dashed",color:"#7486a2",width:1.5},
          data:[[low,low],[high,high]]}],
    };
  }
  const fill=barFill(horizontal);
  const dualLabels=combo && slot>=100;
  const peak=dualLabels ? rows.reduce((max,row)=>Math.max(max,Math.abs(money(row.values[0] ?? 0)),Math.abs(money(row.values[1] ?? 0))),0) : 0;
  const series=(compare ? [0,1] : [index]).map((i):BarSeriesOption|LineSeriesOption|ScatterSeriesOption=>{
    // Keep unavailable values as gaps. Using a zero here would create a false financial result.
    const values=rows.map(row=>row.values[i]===null ? "-" : money(row.values[i]));
    const name=columns[i];
    if (display==="dots") return {type:"scatter",name,symbolSize:15,
      data:values.map((value,n)=>[value,n]),itemStyle:{color:p=>Number((p.value as number[])[0])<0 ? berry : accent,opacity:1,borderWidth:2,borderColor:"#fff"}};
    if (display==="line" || display==="area" || (display==="combo" && i===1)) {
      const color=compare ? amber : accent;
      return {type:"line",name,data:values,connectNulls:false,areaStyle:display==="area" ? {
          color:{type:"linear",x:0,y:0,x2:0,y2:1,colorStops:[{offset:0,color:color+"54"},{offset:1,color:color+"04"}]},
        } : undefined,
        symbol:"circle",symbolSize:combo ? 10 : 9,showAllSymbol:true,
        lineStyle:{width:2.5,color},itemStyle:{color,borderColor:"#fff",borderWidth:2},
        label:{show:dualLabels,position:"top",distance:17,backgroundColor:"#fffaf2",borderRadius:2,padding:[2,5],
          color:"#90500b",fontWeight:600,fontSize:12,formatter:p=>valueLabel(Number(p.value))}};
    }
    const outside=(showValues && (horizontal || slot>=valueSpace)) || (display==="compare" && slot>=140);
    const barColor=(compare ? i===1 : accent===amber) ? amber : fill;
    return {type:"bar",name,data:values,barMaxWidth:horizontal ? 24 : display==="compare" ? 55 : 94,barGap:"12%",
      label:{show:outside || dualLabels,position:dualLabels ? "insideBottom" : "outside",distance:dualLabels ? 10 : 7,
        color:dualLabels ? "#fff" : ink,fontSize:small ? 11 : 12,fontWeight:600,
        formatter:point=>{
          const value=Number(point.value);
          // A short column can't hold both its own value and the budget marker.
          if (dualLabels && (value<=0 || value<peak*0.25)) return "";
          return valueLabel(value);
        }},
      itemStyle:{borderRadius:horizontal ? [0,3,3,0] : [3,3,0,0],
        color:compare ? barColor : point=>{
          if (Number(point.value)<0) return point.dataIndex===focus ? "#92344c" : berry;
          return point.dataIndex===focus ? teal : barColor;
        }}};
  });
  return {...base,
    grid:{top:dualLabels ? 67 : compare ? 50 : 23,bottom:(rotate ? 79 : wrap ? 58 : 34)+(zoom && !horizontal ? 37 : 0),
      left:horizontal ? Math.min(small ? 100 : 162,Math.max(52,...names.slice(0,100).map(n=>n.length*7+18)))+(showValues && negative ? valueSpace : 0) : 52,
      right:horizontal ? (zoom ? 32 : 0)+(showValues ? valueSpace : 19) : 16},
    legend:compare ? {top:1,left:small ? "center" : "right",itemWidth:17,itemHeight:10,itemGap:20,textStyle:{color:ink,fontSize:12,fontWeight:500}} : undefined,
    xAxis:horizontal ? numbers : categories,yAxis:horizontal ? categories : numbers,
    dataZoom:zoom ? [{type:"slider",startValue:start,endValue:start+visible-1,showDetail:false,brushSelect:false,
      borderColor:"#d9e3e9",fillerColor:"#235c851a",handleStyle:{color:blue},
      ...(horizontal ? {yAxisIndex:0,width:16,right:4} : {xAxisIndex:0,height:18,bottom:5})}] : undefined,
    series,
  };
}

export function mountReportChart(host:HTMLDivElement,data:ReportResult,display:Display,select:(index:number,metric:number)=>void,highlight?:string) {
  const chart=init(host,undefined,{renderer:"svg"});
  let width=host.clientWidth;
  function draw() {
    chart.setOption<ChartOption>(chartOptions(data,display,width,highlight),{notMerge:true});
  }
  try {
    draw();
    chart.on("click",event=>{
      if (event.componentType!=="series") return;
      const index=reportIndex(display,data.rows,event);
      if (data.rows[index]) select(index,display==="compare" || display==="combo" ? (event.seriesIndex ?? 0) : data.index);
    });
    const observer=new ResizeObserver(()=>{
      if (!host.clientWidth || chart.isDisposed()) return;
      chart.resize();
      if (width!==host.clientWidth) {
        width=host.clientWidth;
        draw();
      }
    });
    observer.observe(host);
    return ()=>{observer.disconnect();chart.dispose();};
  } catch (error) {
    chart.dispose();
    throw error;
  }
}
