import { Button, Text } from 'react-native';
export default function HomeScreen({ navigation }) {
  return (<><Text>Today</Text><Button title="Start workout" onPress={() => navigation.navigate('Workout', { id: 1 })} /></>);
}
