<script>
  import { goto } from "$app/navigation";
</script>
<h1>Today</h1>
<button on:click={() => goto("/entries/new")}>Write</button>
