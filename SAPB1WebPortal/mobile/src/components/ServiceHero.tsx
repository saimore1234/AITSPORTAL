import {LinearGradient} from 'expo-linear-gradient';
import {Text,View} from 'react-native';
import {Ionicons} from '@expo/vector-icons';
import Animated,{FadeInDown,ZoomIn,useReducedMotion} from 'react-native-reanimated';
import {font,useTheme} from '../theme';
import {Button} from './ui';

export function ServiceHero({items,book}:{items:[string,number][],book?:()=>void}){
 const {c}=useTheme();
 const reduce=useReducedMotion();
 return <Animated.View entering={reduce?undefined:FadeInDown.duration(460)}>
 <LinearGradient colors={[c.navy2,c.navy]} start={{x:0,y:0}} end={{x:1,y:1}} style={{padding:18,gap:16,borderRadius:22,overflow:'hidden'}}>
 {[120,174,228].map((size,i)=><Animated.View pointerEvents="none" key={size} entering={reduce?undefined:ZoomIn.delay(i*100).duration(620)} style={{position:'absolute',right:22-size/2,top:20-size/2,height:size,width:size,borderWidth:1,borderRadius:size,borderColor:'#F1D49A35'}}/>)}
 <View style={{flexDirection:'row',alignItems:'center',gap:8}}>
 <Ionicons name={book?'construct-outline':'briefcase-outline'} color="#F1D49A" size={20}/>
 <Text style={{fontFamily:font.bodyBold,fontSize:12,letterSpacing:1.5,color:'#F1D49A',flex:1}}>{book?'YOUR SERVICE':'MY WORKLOAD'}</Text></View>
 <View style={{flexDirection:'row',flexWrap:'wrap',gap:12}}>
 {items.map(([label,value],i)=><Animated.View key={label} entering={reduce?undefined:FadeInDown.delay(120+i*90).duration(380)} style={{flexGrow:1,flexBasis:76}}>
 <Text style={{fontSize:29,fontFamily:font.bodyBold,color:'white'}}>{value}</Text>
 <Text style={{fontSize:13,fontFamily:font.bodyMedium,color:'#DAE5F7'}}>{label}</Text></Animated.View>)}
 </View>
 {book?<Button title="Raise a service request" kind="gold" onPress={book}/>:null}
 </LinearGradient></Animated.View>
}
