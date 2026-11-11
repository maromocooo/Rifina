import { Link, router } from 'expo-router';
import { FlatList, Pressable, Text } from 'react-native';
export default function MyPlants() {
  return (
    <>
      <FlatList data={[]} renderItem={() => <Link href="/plant/1">Monstera</Link>} />
      <Pressable onPress={() => router.push('/add-plant')}><Text>Add plant</Text></Pressable>
    </>
  );
}
