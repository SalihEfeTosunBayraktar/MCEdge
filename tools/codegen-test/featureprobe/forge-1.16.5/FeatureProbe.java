package dev.mcedge.wavethree.custom;

// Q342 runtime probe (copied in by tools/codegen-test/feature-banner-runtime.sh, removed afterwards): /featureprobe checks the
// ruby_ore and ruby_pillar features (registered, in plains and not in desert, the configured-only pillar in no biome; ruby_ore
// in freshly generated chunks of plains and not of desert; ruby_pillar placed by hand) and the ruby_pattern
// banner pattern (in the enum, held by the ruby_banner_pattern item, applied by a loom).
@net.minecraftforge.fml.common.Mod.EventBusSubscriber(modid = "wavethree")
public final class FeatureProbe {
    private FeatureProbe() {}

    private static net.minecraft.util.ResourceLocation rl(String id) {
        return new net.minecraft.util.ResourceLocation(id);
    }

    private static boolean has(net.minecraft.world.biome.Biome biome, net.minecraft.world.gen.feature.ConfiguredFeature<?, ?> feature) {
        for (java.util.List<java.util.function.Supplier<net.minecraft.world.gen.feature.ConfiguredFeature<?, ?>>> step : biome.getGenerationSettings().features()) {
            for (java.util.function.Supplier<net.minecraft.world.gen.feature.ConfiguredFeature<?, ?>> s : step) if (s.get() == feature) return true;
        }
        return false;
    }

    /** Whether the features of the chunk and of those around it are the biome's (a chunk gets those of the biome at its middle). */
    private static boolean inside(net.minecraft.world.server.ServerWorld level, net.minecraft.world.biome.Biome biome, int cx, int cz) {
        for (int x = cx - 1; x <= cx + 1; x++) {
            for (int z = cz - 1; z <= cz + 1; z++) {
                if (level.getChunkSource().getGenerator().getBiomeSource().getNoiseBiome((x << 2) + 2, 2, (z << 2) + 2) != biome) return false;
            }
        }
        return true;
    }

    /** Lamps (y 0..64) in up to nine chunks wholly inside the biome nearest to 6400 6400, generated now; "none" without any. */
    private static String lampsNear(net.minecraft.world.server.ServerWorld level, net.minecraft.util.registry.Registry<net.minecraft.world.biome.Biome> biomes, net.minecraft.util.RegistryKey<net.minecraft.world.biome.Biome> key) {
        net.minecraft.util.math.BlockPos at = level.findNearestBiome(biomes.get(key), new net.minecraft.util.math.BlockPos(6400, 64, 6400), 6400, 8);
        if (at == null) return "none";
        net.minecraft.block.Block lamp = net.minecraftforge.registries.ForgeRegistries.BLOCKS.getValue(rl("wavethree:ruby_lamp"));
        int cx = at.getX() >> 4, cz = at.getZ() >> 4, n = 0, chunks = 0;
        for (int x = cx - 48; x <= cx + 48 && chunks < 9; x++) {
            for (int z = cz - 48; z <= cz + 48 && chunks < 9; z++) {
                if (!inside(level, biomes.get(key), x, z)) continue;
                chunks++;
                net.minecraft.world.chunk.IChunk chunk = level.getChunk(x, z);
                for (net.minecraft.util.math.BlockPos p : net.minecraft.util.math.BlockPos.betweenClosed(x << 4, 0, z << 4, (x << 4) + 15, 64, (z << 4) + 15)) if (chunk.getBlockState(p).getBlock() == lamp) n++;
            }
        }
        return chunks == 0 ? "none" : String.valueOf(n);
    }

    @SuppressWarnings("unchecked")
    @net.minecraftforge.eventbus.api.SubscribeEvent
    public static void commands(net.minecraftforge.event.RegisterCommandsEvent event) {
        event.getDispatcher().register(net.minecraft.command.Commands.literal("featureprobe").executes(ctx -> {
          try {
            net.minecraft.world.server.ServerWorld level = ctx.getSource().getLevel();
            net.minecraft.world.gen.ChunkGenerator generator = level.getChunkSource().getGenerator();
            net.minecraft.world.gen.feature.ConfiguredFeature<?, ?> ore = net.minecraft.util.registry.WorldGenRegistries.CONFIGURED_FEATURE.get(rl("wavethree:ruby_ore"));
            net.minecraft.world.gen.feature.ConfiguredFeature<?, ?> pillar = net.minecraft.util.registry.WorldGenRegistries.CONFIGURED_FEATURE.get(rl("wavethree:ruby_pillar"));
            net.minecraft.world.gen.feature.Feature<?> oreFeature = net.minecraftforge.registries.ForgeRegistries.FEATURES.getValue(rl("wavethree:ruby_ore"));
            net.minecraft.world.gen.feature.Feature<?> pillarFeature = net.minecraftforge.registries.ForgeRegistries.FEATURES.getValue(rl("wavethree:ruby_pillar"));
            System.out.println("[feature] registered ore " + (ore != null) + " " + (oreFeature != null) + " pillar " + (pillar != null) + " " + (pillarFeature != null));
            if (ore == null || pillar == null || oreFeature == null || pillarFeature == null) return 0;

            net.minecraft.util.registry.Registry<net.minecraft.world.biome.Biome> biomes = level.getServer().registryAccess().registryOrThrow(net.minecraft.util.registry.Registry.BIOME_REGISTRY);
            boolean pillarAnywhere = false;
            for (net.minecraft.world.biome.Biome b : biomes) pillarAnywhere |= has(b, pillar);
            System.out.println("[feature] biomes plains " + has(biomes.get(net.minecraft.world.biome.Biomes.PLAINS), ore) + " desert " + has(biomes.get(net.minecraft.world.biome.Biomes.DESERT), ore) + " pillar " + pillarAnywhere);

            // The ore through world generation: fresh chunks around the nearest plains and desert far from spawn.
            System.out.println("[feature] ore lamps plains " + lampsNear(level, biomes, net.minecraft.world.biome.Biomes.PLAINS) + " desert " + lampsNear(level, biomes, net.minecraft.world.biome.Biomes.DESERT));

            net.minecraft.util.math.BlockPos top = new net.minecraft.util.math.BlockPos(8, 100, 8);
            boolean pillarPlaced = ((net.minecraft.world.gen.feature.Feature<net.minecraft.world.gen.feature.NoFeatureConfig>) pillarFeature).place(level, generator, new java.util.Random(1), top, net.minecraft.world.gen.feature.IFeatureConfig.NONE);
            System.out.println("[feature] pillar placed " + pillarPlaced + " block " + level.getBlockState(top).getBlock().getRegistryName());

            net.minecraft.tileentity.BannerPattern pattern = null;
            for (net.minecraft.tileentity.BannerPattern p : net.minecraft.tileentity.BannerPattern.values()) if (p.getHashname().equals("wavethree_ruby_pattern")) pattern = p;
            net.minecraft.item.Item item = net.minecraftforge.registries.ForgeRegistries.ITEMS.getValue(rl("wavethree:ruby_banner_pattern"));
            boolean holds = item instanceof net.minecraft.item.BannerPatternItem && ((net.minecraft.item.BannerPatternItem) item).getBannerPattern() == pattern;
            System.out.println("[banner] pattern " + (pattern != null ? pattern.name() : "missing") + " item " + holds);
            net.minecraft.entity.player.PlayerEntity player = net.minecraftforge.common.util.FakePlayerFactory.getMinecraft(level);
            net.minecraft.inventory.container.LoomContainer loom = new net.minecraft.inventory.container.LoomContainer(0, player.inventory);
            loom.getSlot(0).set(new net.minecraft.item.ItemStack(net.minecraft.item.Items.WHITE_BANNER));
            loom.getSlot(1).set(new net.minecraft.item.ItemStack(net.minecraft.item.Items.RED_DYE));
            loom.getSlot(2).set(new net.minecraft.item.ItemStack(item));
            net.minecraft.item.ItemStack result = loom.getSlot(3).getItem();
            net.minecraft.nbt.ListNBT patterns = result.getOrCreateTagElement("BlockEntityTag").getList("Patterns", 10);
            System.out.println("[banner] loom " + result.getItem().getRegistryName() + " " + (patterns.isEmpty() ? "none" : patterns.getCompound(0).getString("Pattern") + " color " + patterns.getCompound(0).getInt("Color")));
            return 1;
          } catch (RuntimeException e) {
            System.out.println("[feature] probe failed " + e);
            e.printStackTrace(System.out);
            return 0;
          }
        }));
    }
}
