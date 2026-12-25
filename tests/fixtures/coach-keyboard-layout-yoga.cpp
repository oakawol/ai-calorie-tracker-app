#include <yoga/Yoga.h>
#include <cstdio>
#include <algorithm>
#include <cmath>
#include <iostream>
#include <string>
int main(){
  std::string name;float w,rootH,padding,body,header,hint,padTop,padBottom,photo,note,tools,input;int compact,fits,escape;int count=0,failed=0;
  while(std::cin>>name>>w>>rootH>>padding>>body>>header>>hint>>padTop>>padBottom>>photo>>note>>tools>>input>>compact>>fits>>escape){
    auto root=YGNodeNew(),inner=YGNodeNew(),upper=YGNodeNew(),headerNode=YGNodeNew(),list=YGNodeNew(),composer=YGNodeNew(),inputNode=YGNodeNew();
    YGNodeStyleSetWidth(root,w);YGNodeStyleSetHeight(root,rootH);YGNodeStyleSetFlexDirection(root,YGFlexDirectionColumn);YGNodeStyleSetPadding(root,YGEdgeBottom,padding);
    YGNodeStyleSetFlex(inner,1);YGNodeStyleSetMinHeight(inner,0);YGNodeInsertChild(root,inner,0);
    YGNodeStyleSetFlex(upper,1);YGNodeStyleSetMinHeight(upper,0);if(compact)YGNodeStyleSetOverflow(upper,YGOverflowHidden);YGNodeInsertChild(inner,upper,0);
    YGNodeStyleSetHeight(headerNode,header);YGNodeStyleSetFlexShrink(headerNode,0);YGNodeInsertChild(upper,headerNode,0);
    if(hint){auto n=YGNodeNew();YGNodeStyleSetHeight(n,hint);YGNodeStyleSetFlexShrink(n,0);YGNodeInsertChild(upper,n,YGNodeGetChildCount(upper));}
    YGNodeStyleSetFlex(list,1);YGNodeStyleSetMinHeight(list,0);YGNodeInsertChild(upper,list,YGNodeGetChildCount(upper));
    YGNodeStyleSetFlexShrink(composer,0);YGNodeStyleSetPadding(composer,YGEdgeTop,padTop);YGNodeStyleSetPadding(composer,YGEdgeBottom,padBottom);YGNodeStyleSetBorder(composer,YGEdgeTop,1);YGNodeInsertChild(inner,composer,1);
    for(float h:{note,photo,tools})if(h){auto n=YGNodeNew();YGNodeStyleSetHeight(n,h);YGNodeStyleSetFlexShrink(n,0);YGNodeInsertChild(composer,n,YGNodeGetChildCount(composer));}
    YGNodeStyleSetHeight(inputNode,std::max(44.f,input)+10);YGNodeStyleSetFlexShrink(inputNode,0);YGNodeInsertChild(composer,inputNode,YGNodeGetChildCount(composer));
    YGNodeCalculateLayout(root,w,rootH,YGDirectionLTR);
    float measured=YGNodeLayoutGetHeight(inner),y=YGNodeLayoutGetTop(composer)+YGNodeLayoutGetTop(inputNode),h=YGNodeLayoutGetHeight(inputNode),visible=std::max(0.f,std::min(h,measured-y));
    bool ok=std::abs(measured-body)<1.1f&&(!fits||std::abs(visible-h)<1.1f);
    if(name=="normal-390-premium"||name=="normal-keyboard-hidden")ok=ok&&!compact;
    if(name=="extreme-safe-area")ok=ok&&escape;
    std::printf("%s body %.0f compact %d upper %.0f header %.0f list %.0f input %.0f/%.0f escape %d %s\n",name.c_str(),measured,compact,YGNodeLayoutGetHeight(upper),YGNodeLayoutGetHeight(headerNode),YGNodeLayoutGetHeight(list),visible,h,escape,ok?"PASS":"FAIL");
    count++;if(!ok)failed++;YGNodeFreeRecursive(root);
  }
  std::printf("%d/%d passed\n",count-failed,count);return failed?1:0;
}
