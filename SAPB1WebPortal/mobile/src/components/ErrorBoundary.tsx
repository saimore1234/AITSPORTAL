import { Component, type ReactNode } from 'react';
import { Text, View } from 'react-native';
import { Button } from './ui';

/** A crash on one screen becomes a friendly recovery screen, not a blank app. */
export class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean; detail: string }> {
  state = { failed: false, detail: '' };
  static getDerivedStateFromError(e: unknown) { return { failed: true, detail: String((e as Error)?.message ?? e).slice(0, 220) }; }
  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 14, backgroundColor: '#0B1F3A' }}>
        <Text style={{ color: '#fff', fontSize: 22, fontWeight: '700', textAlign: 'center' }}>Something went wrong</Text>
        <Text style={{ color: '#C9D4E5', fontSize: 15, textAlign: 'center' }}>The screen could not be shown. Your work on the server is safe.</Text>
        {this.state.detail ? <Text selectable style={{ color: '#8FA3C0', fontSize: 12, textAlign: 'center' }}>Details for support: {this.state.detail}</Text> : null}
        <Button title="Try again" kind="gold" onPress={() => this.setState({ failed: false, detail: '' })} />
      </View>
    );
  }
}
