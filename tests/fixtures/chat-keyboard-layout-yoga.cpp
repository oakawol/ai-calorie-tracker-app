// Manual independent Yoga geometry regression; no native app build.
// From repo root:
// YOGA="$PWD/node_modules/react-native/ReactCommon/yoga"
// g++ -std=c++20 -O0 -I"$YOGA" tests/fixtures/chat-keyboard-layout-yoga.cpp $(find "$YOGA/yoga" -name '*.cpp') -o /tmp/chat-layout-yoga
// node tests/fixtures/chat-keyboard-layout-cases.cjs | /tmp/chat-layout-yoga
#include <algorithm>
#include <cmath>
#include <iostream>
#include <string>
#include <yoga/Yoga.h>
struct Geometry { float list, top, height, visible, upper; };
Geometry measure(float width, float rootHeight, float rootPadding, float topGap, float reply, float mentions, float accessoryTop, float accessoryBottom, float composer, float bottom, float keyboardTop, bool wrapped) {
  auto root=YGNodeNew(), body=YGNodeNew(), upper=YGNodeNew(), list=YGNodeNew(), input=YGNodeNew();
  YGNodeStyleSetWidth(root,width);YGNodeStyleSetHeight(root,rootHeight);YGNodeStyleSetFlexDirection(root,YGFlexDirectionColumn);
  YGNodeStyleSetPadding(root,YGEdgeBottom,rootPadding);
  YGNodeStyleSetFlex(body,1);YGNodeStyleSetMinHeight(body,0);YGNodeInsertChild(root,body,0);
  YGNodeRef holder=body;
  if(wrapped){YGNodeStyleSetFlex(upper,1);YGNodeStyleSetMinHeight(upper,0);YGNodeStyleSetOverflow(upper,YGOverflowHidden);YGNodeInsertChild(body,upper,0);holder=upper;}
  YGNodeStyleSetFlex(list,1);YGNodeStyleSetMinHeight(list,0);YGNodeStyleSetMargin(list,YGEdgeTop,topGap);YGNodeInsertChild(holder,list,0);
  for(float height:{reply,accessoryTop,mentions,accessoryBottom}){auto child=YGNodeNew();YGNodeStyleSetHeight(child,height);YGNodeStyleSetFlexShrink(child,0);YGNodeInsertChild(holder,child,YGNodeGetChildCount(holder));}
  YGNodeStyleSetHeight(input,composer);YGNodeStyleSetFlexShrink(input,0);YGNodeStyleSetMargin(input,YGEdgeBottom,bottom);YGNodeInsertChild(body,input,YGNodeGetChildCount(body));
  YGNodeCalculateLayout(root,width,rootHeight,YGDirectionLTR);
  const float y=YGNodeLayoutGetTop(body)+YGNodeLayoutGetTop(input),h=YGNodeLayoutGetHeight(input);
  const Geometry result={YGNodeLayoutGetHeight(list),y,h,std::max(0.f,std::min(h,keyboardTop-y)),wrapped?YGNodeLayoutGetHeight(upper):0};
  YGNodeFreeRecursive(root);if(!wrapped)YGNodeFree(upper);
  return result;
}
float probeAccessory(float cap,float natural){
  auto root=YGNodeNew(),upper=YGNodeNew(),outer=YGNodeNew(),inner=YGNodeNew(),card=YGNodeNew();
  YGNodeStyleSetWidth(root,320);YGNodeStyleSetHeight(root,288);YGNodeStyleSetFlex(upper,1);YGNodeInsertChild(root,upper,0);
  YGNodeStyleSetMaxHeight(outer,cap);YGNodeStyleSetOverflow(outer,YGOverflowHidden);YGNodeInsertChild(upper,outer,0);
  YGNodeStyleSetFlexShrink(inner,0);YGNodeInsertChild(outer,inner,0);
  YGNodeStyleSetHeight(card,natural);YGNodeInsertChild(inner,card,0);
  YGNodeCalculateLayout(root,320,288,YGDirectionLTR);float measured=YGNodeLayoutGetHeight(inner);YGNodeFreeRecursive(root);return measured;
}
int main(){
  std::string name;float width,root,padding,keyboardTop,bottom,top,reply,mentions,accessoryTop,accessoryBottom,composer,normalTop;int compact,fits,failed=0,count=0;
  while(std::cin>>name>>width>>root>>padding>>keyboardTop>>bottom>>top>>reply>>mentions>>accessoryTop>>accessoryBottom>>composer>>compact>>normalTop>>fits){
    auto next=measure(width,root,padding,top,reply,mentions,accessoryTop,accessoryBottom,composer,bottom,keyboardTop,true);
    auto pre=measure(width,root,padding,normalTop,reply,mentions,accessoryTop,accessoryBottom,composer,bottom,keyboardTop,false);
    bool ok=(!fits||std::abs(next.visible-next.height)<1)
      && (compact|| (std::abs(pre.top-next.top)<1&&std::abs(pre.list-next.list)<1));
    std::cout<<name<<" compact="<<compact<<" input="<<next.visible<<"/"<<next.height<<" list="<<next.list<<" originalHeaderList="<<pre.list<<" upper="<<next.upper<<" "<<(ok?"PASS":"FAIL")<<"\n";
    count++;if(!ok)failed++;
  }
  const float zero=probeAccessory(0,120),probe=probeAccessory(1,120),empty=probeAccessory(1,0);
  std::cout<<"accessory-native-probe cap0="<<zero<<" cap1="<<probe<<" empty="<<empty<<"\n";
  if(zero!=0||probe!=120||empty!=0)failed++;
  return count==11&&!failed?0:1;
}
