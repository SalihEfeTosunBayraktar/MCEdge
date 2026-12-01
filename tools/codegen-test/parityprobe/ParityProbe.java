package dev.mcedge.wavethree.custom;

// Q308 runtime probe on Fabric (copied in by tools/codegen-test/parity-runtime.sh with ParityProbeMixin, removed
// afterwards). At tick 100 it builds the machines in a forced chunk and checks what answers at once; at tick 700 it
// reads what the stands brewed and the beacon's beam. One source for fabric-1.21.5 and fabric-26.3.
public final class ParityProbe {
    private ParityProbe() {}

    private static final net.minecraft.core.BlockPos ORIGIN = new net.minecraft.core.BlockPos(40, 200, 40);
    private static final net.minecraft.core.BlockPos MENU_STAND = ORIGIN;
    private static final net.minecraft.core.BlockPos HOPPER_STAND = ORIGIN.offset(4, 0, 0);
    private static final net.minecraft.core.BlockPos POTION_STAND = ORIGIN.offset(8, 0, 0);
    private static final net.minecraft.core.BlockPos TANK = ORIGIN.offset(0, 0, 4);
    private static final net.minecraft.core.BlockPos TABLE = ORIGIN.offset(0, -10, 10);
    private static final net.minecraft.core.BlockPos BEACON = ORIGIN.offset(10, -20, 10);

    static void line(String text) {
        System.out.println("[parity] " + text);
    }

    static String item(net.minecraft.world.item.ItemStack stack) {
        return stack.isEmpty() ? "empty" : net.minecraft.core.registries.BuiltInRegistries.ITEM.getKey(stack.getItem()).toString();
    }

    /** The menu index of the player's first hotbar slot. */
    static int hotbar0(net.minecraft.world.inventory.AbstractContainerMenu menu, net.minecraft.world.entity.player.Player player) {
        for (int i = 0; i < menu.slots.size(); i++) {
            var slot = menu.slots.get(i);
            if (slot.container == player.getInventory() && slot.getContainerSlot() == 0) return i;
        }
        throw new IllegalStateException("no hotbar slot");
    }

    static void clear(net.minecraft.server.level.ServerLevel level) {
        for (net.minecraft.core.BlockPos pos : net.minecraft.core.BlockPos.betweenClosed(ORIGIN.offset(-4, -24, -4), ORIGIN.offset(16, 4, 16))) {
            level.setBlock(pos, net.minecraft.world.level.block.Blocks.AIR.defaultBlockState(), 2);
        }
    }

    public static void setup(net.minecraft.server.MinecraftServer server) {
        net.minecraft.server.level.ServerLevel level = server.overworld();
        for (int cx = 2; cx <= 3; cx++) for (int cz = 2; cz <= 3; cz++) level.setChunkForced(cx, cz, true);
        clear(level);
        net.fabricmc.fabric.api.entity.FakePlayer player = net.fabricmc.fabric.api.entity.FakePlayer.get(level);

        // Brewing, player path: shift-click a ruby and a glass bottle from the inventory into the stand.
        level.setBlock(MENU_STAND, net.minecraft.world.level.block.Blocks.BREWING_STAND.defaultBlockState(), 3);
        var menuStand = (net.minecraft.world.level.block.entity.BrewingStandBlockEntity) level.getBlockEntity(MENU_STAND);
        var menu = new net.minecraft.world.inventory.BrewingStandMenu(1, player.getInventory(), menuStand, new net.minecraft.world.inventory.SimpleContainerData(4));
        line("brew menu ruby mayPlace=" + menu.getSlot(3).mayPlace(new net.minecraft.world.item.ItemStack(dev.mcedge.wavethree.WavethreeMod.RUBY))
            + " stick mayPlace=" + menu.getSlot(3).mayPlace(new net.minecraft.world.item.ItemStack(net.minecraft.world.item.Items.STICK)));
        player.getInventory().setItem(0, new net.minecraft.world.item.ItemStack(dev.mcedge.wavethree.WavethreeMod.RUBY));
        menu.quickMoveStack(player, hotbar0(menu, player));
        player.getInventory().setItem(0, new net.minecraft.world.item.ItemStack(net.minecraft.world.item.Items.GLASS_BOTTLE));
        menu.quickMoveStack(player, hotbar0(menu, player));
        menuStand.setItem(4, new net.minecraft.world.item.ItemStack(net.minecraft.world.item.Items.BLAZE_POWDER));
        line("brew menu slots bottle=" + item(menuStand.getItem(0)) + " ingredient=" + item(menuStand.getItem(3)));

        // Brewing, hopper path: a hopper above feeds the ruby, one at the side the bottle and the fuel.
        level.setBlock(HOPPER_STAND, net.minecraft.world.level.block.Blocks.BREWING_STAND.defaultBlockState(), 3);
        level.setBlock(HOPPER_STAND.above(), net.minecraft.world.level.block.Blocks.HOPPER.defaultBlockState()
            .setValue(net.minecraft.world.level.block.HopperBlock.FACING, net.minecraft.core.Direction.DOWN), 3);
        level.setBlock(HOPPER_STAND.east(), net.minecraft.world.level.block.Blocks.HOPPER.defaultBlockState()
            .setValue(net.minecraft.world.level.block.HopperBlock.FACING, net.minecraft.core.Direction.WEST), 3);
        var hopperStand = (net.minecraft.world.level.block.entity.BrewingStandBlockEntity) level.getBlockEntity(HOPPER_STAND);
        line("brew hopper canPlace ruby=" + hopperStand.canPlaceItem(3, new net.minecraft.world.item.ItemStack(dev.mcedge.wavethree.WavethreeMod.RUBY))
            + " stick=" + hopperStand.canPlaceItem(3, new net.minecraft.world.item.ItemStack(net.minecraft.world.item.Items.STICK)));
        ((net.minecraft.world.Container) level.getBlockEntity(HOPPER_STAND.above())).setItem(0, new net.minecraft.world.item.ItemStack(dev.mcedge.wavethree.WavethreeMod.RUBY));
        var side = (net.minecraft.world.Container) level.getBlockEntity(HOPPER_STAND.east());
        side.setItem(0, new net.minecraft.world.item.ItemStack(net.minecraft.world.item.Items.GLASS_BOTTLE));
        side.setItem(1, new net.minecraft.world.item.ItemStack(net.minecraft.world.item.Items.BLAZE_POWDER));

        // Brewing with a tag reagent on a potion input, slots filled directly.
        level.setBlock(POTION_STAND, net.minecraft.world.level.block.Blocks.BREWING_STAND.defaultBlockState(), 3);
        var potionStand = (net.minecraft.world.level.block.entity.BrewingStandBlockEntity) level.getBlockEntity(POTION_STAND);
        potionStand.setItem(0, net.minecraft.world.item.alchemy.PotionContents.createItemStack(net.minecraft.world.item.Items.POTION, net.minecraft.world.item.alchemy.Potions.WATER));
        potionStand.setItem(3, new net.minecraft.world.item.ItemStack(net.minecraft.world.item.Items.CHARCOAL));
        potionStand.setItem(4, new net.minecraft.world.item.ItemStack(net.minecraft.world.item.Items.BLAZE_POWDER));

        // Energy: Team Reborn Energy is loaded and the tank answers EnergyStorage.SIDED with its limits.
        line("energy mod loaded=" + net.fabricmc.loader.api.FabricLoader.getInstance().isModLoaded("team_reborn_energy"));
        level.setBlock(TANK, dev.mcedge.wavethree.WavethreeMod.RUBY_TANK.defaultBlockState(), 3);
        team.reborn.energy.api.EnergyStorage storage = team.reborn.energy.api.EnergyStorage.SIDED.find(level, TANK, net.minecraft.core.Direction.UP);
        if (storage == null) {
            line("energy storage=none");
        } else {
            long start = storage.getAmount();
            long inserted;
            long extracted;
            try (var tx = net.fabricmc.fabric.api.transfer.v1.transaction.Transaction.openOuter()) {
                inserted = storage.insert(500, tx);
                tx.commit();
            }
            long afterInsert = storage.getAmount();
            try (var tx = net.fabricmc.fabric.api.transfer.v1.transaction.Transaction.openOuter()) {
                extracted = storage.extract(999, tx);
                tx.commit();
            }
            line("energy start=" + start + " capacity=" + storage.getCapacity() + " inserted=" + inserted + " after=" + afterInsert
                + " extracted=" + extracted + " end=" + storage.getAmount());
        }

        // isCuredbyHoney: a honey bottle drunk by the fake player removes the hidden effect (and still poison, as vanilla).
        player.addEffect(new net.minecraft.world.effect.MobEffectInstance(dev.mcedge.wavethree.init.WavethreeModMobEffects.HIDDEN_EFFECT, 600));
        player.addEffect(new net.minecraft.world.effect.MobEffectInstance(net.minecraft.world.effect.MobEffects.POISON, 600));
        boolean hadHidden = player.hasEffect(dev.mcedge.wavethree.init.WavethreeModMobEffects.HIDDEN_EFFECT);
        new net.minecraft.world.item.ItemStack(net.minecraft.world.item.Items.HONEY_BOTTLE).finishUsingItem(level, player);
        line("honey before=" + hadHidden + " hidden=" + player.hasEffect(dev.mcedge.wavethree.init.WavethreeModMobEffects.HIDDEN_EFFECT)
            + " poison=" + player.hasEffect(net.minecraft.world.effect.MobEffects.POISON));

        // isPiglinCurrency: PiglinAi.isBarterCurrency is what piglins ask before taking and bartering an item.
        try {
            var barter = net.minecraft.world.entity.monster.piglin.PiglinAi.class.getDeclaredMethod("isBarterCurrency", net.minecraft.world.item.ItemStack.class);
            barter.setAccessible(true);
            line("piglin currency_gem=" + barter.invoke(null, new net.minecraft.world.item.ItemStack(dev.mcedge.wavethree.WavethreeMod.CURRENCY_GEM))
                + " ruby=" + barter.invoke(null, new net.minecraft.world.item.ItemStack(dev.mcedge.wavethree.WavethreeMod.RUBY))
                + " gold=" + barter.invoke(null, new net.minecraft.world.item.ItemStack(net.minecraft.world.item.Items.GOLD_INGOT)));
        } catch (ReflectiveOperationException e) {
            line("piglin error=" + e);
        }

        // enchantPowerBonus 2.5: four parity blocks around a table give power 10, so the third cost is at least 20
        // (vanilla would count them as four bookshelves: at most 15).
        level.setBlock(TABLE, net.minecraft.world.level.block.Blocks.ENCHANTING_TABLE.defaultBlockState(), 3);
        for (net.minecraft.core.BlockPos offset : java.util.List.of(new net.minecraft.core.BlockPos(2, 0, 0), new net.minecraft.core.BlockPos(-2, 0, 0),
                new net.minecraft.core.BlockPos(0, 0, 2), new net.minecraft.core.BlockPos(0, 0, -2))) {
            level.setBlock(TABLE.offset(offset), dev.mcedge.wavethree.WavethreeMod.PARITY_BLOCK.defaultBlockState(), 3);
        }
        var enchant = new net.minecraft.world.inventory.EnchantmentMenu(2, player.getInventory(), net.minecraft.world.inventory.ContainerLevelAccess.create(level, TABLE));
        enchant.getSlot(0).set(new net.minecraft.world.item.ItemStack(net.minecraft.world.item.Items.DIAMOND_SWORD));
        line("enchant costs=" + enchant.costs[0] + "," + enchant.costs[1] + "," + enchant.costs[2]);

        // beaconColorModifier: an iron base, a beacon and a parity block above it.
        for (int x = -1; x <= 1; x++) for (int z = -1; z <= 1; z++) {
            level.setBlock(BEACON.offset(x, -1, z), net.minecraft.world.level.block.Blocks.IRON_BLOCK.defaultBlockState(), 3);
        }
        level.setBlock(BEACON, net.minecraft.world.level.block.Blocks.BEACON.defaultBlockState(), 3);
        level.setBlock(BEACON.above(), dev.mcedge.wavethree.WavethreeMod.PARITY_BLOCK.defaultBlockState(), 3);
        line("setup done");
    }

    public static void check(net.minecraft.server.MinecraftServer server) {
        net.minecraft.server.level.ServerLevel level = server.overworld();
        var menuStand = (net.minecraft.world.level.block.entity.BrewingStandBlockEntity) level.getBlockEntity(MENU_STAND);
        var hopperStand = (net.minecraft.world.level.block.entity.BrewingStandBlockEntity) level.getBlockEntity(HOPPER_STAND);
        var potionStand = (net.minecraft.world.level.block.entity.BrewingStandBlockEntity) level.getBlockEntity(POTION_STAND);
        line("brew menu result=" + item(menuStand.getItem(0)) + " ingredient=" + item(menuStand.getItem(3)));
        line("brew hopper result=" + item(hopperStand.getItem(0)) + " ingredient=" + item(hopperStand.getItem(3)));
        line("brew potion result=" + item(potionStand.getItem(0)) + " ingredient=" + item(potionStand.getItem(3)));
        var beacon = (net.minecraft.world.level.block.entity.BeaconBlockEntity) level.getBlockEntity(BEACON);
        StringBuilder colors = new StringBuilder();
        for (var section : beacon.getBeamSections()) colors.append(String.format("%08X ", section.getColor()));
        line("beacon sections=" + colors.toString().trim());
        for (int cx = 2; cx <= 3; cx++) for (int cz = 2; cz <= 3; cz++) level.setChunkForced(cx, cz, false);
    }
}
