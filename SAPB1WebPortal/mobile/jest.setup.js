// The native animation engine does not exist in Jest. This small stand-in keeps the same API the app uses, with no motion, so components render and can be tested.
jest.mock('react-native-worklets', () => ({}));
jest.mock('react-native-reanimated', () => {
  const React = require('react');
  const { View } = require('react-native');
  const chain = () => { const o = {}; ['delay', 'duration', 'springify', 'damping'].forEach(k => { o[k] = () => o; }); return o; };
  const id = v => v;
  return {
    __esModule: true,
    default: { View },
    useSharedValue: v => React.useRef({ value: v }).current,
    useAnimatedStyle: f => f(),
    useReducedMotion: () => true,
    withTiming: id, withSpring: id, withDelay: (_d, v) => v, withRepeat: id, withSequence: (...a) => a[a.length - 1],
    FadeIn: chain(), FadeInDown: chain(), FadeInUp: chain(),
  };
});
