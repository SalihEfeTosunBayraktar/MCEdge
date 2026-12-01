package dev.mcedge.wavethree.custom;

// Q347 runtime probe (copied in by tools/codegen-test/potion-runtime.sh, removed afterwards): /potionprobe asks the
// server's recipe manager which recipe each input makes. A water bottle must match the potion_water_* recipes and an
// awkward potion none; a tipped arrow of ruby_brew must match potion_brew_cutting and one of poison none.
@net.minecraftforge.fml.common.Mod.EventBusSubscriber(modid = "wavethree")
public final class PotionProbe {
    private PotionProbe() {}

    @net.minecraftforge.eventbus.api.SubscribeEvent
    public static void commands(net.minecraftforge.event.RegisterCommandsEvent event) {
        event.getDispatcher().register(net.minecraft.command.Commands.literal("potionprobe").executes(ctx -> {
            run(ctx.getSource().getServer());
            return 1;
        }));
    }

    static String id(java.util.Optional<? extends net.minecraft.item.crafting.IRecipe<?>> found) {
        return found.map(r -> r.getId().toString()).orElse("none");
    }

    static net.minecraft.inventory.CraftingInventory grid(int w, int h, net.minecraft.item.ItemStack... stacks) {
        net.minecraft.inventory.container.Container menu = new net.minecraft.inventory.container.Container(null, 0) {
            @Override
            public boolean stillValid(net.minecraft.entity.player.PlayerEntity player) { return true; }
        };
        net.minecraft.inventory.CraftingInventory inv = new net.minecraft.inventory.CraftingInventory(menu, w, h);
        for (int i = 0; i < stacks.length; i++) inv.setItem(i, stacks[i]);
        return inv;
    }

    static net.minecraft.item.ItemStack potion(net.minecraft.item.Item item, net.minecraft.potion.Potion type) {
        return net.minecraft.potion.PotionUtils.setPotion(new net.minecraft.item.ItemStack(item), type);
    }

    public static void run(net.minecraft.server.MinecraftServer server) {
        net.minecraft.world.World level = server.overworld();
        net.minecraft.item.crafting.RecipeManager recipes = server.getRecipeManager();
        net.minecraft.item.ItemStack water = potion(net.minecraft.item.Items.POTION, net.minecraft.potion.Potions.WATER);
        net.minecraft.item.ItemStack awkward = potion(net.minecraft.item.Items.POTION, net.minecraft.potion.Potions.AWKWARD);
        net.minecraft.item.ItemStack stick = new net.minecraft.item.ItemStack(net.minecraft.item.Items.STICK);
        net.minecraft.potion.Potion brew = net.minecraftforge.registries.ForgeRegistries.POTION_TYPES.getValue(new net.minecraft.util.ResourceLocation("wavethree", "ruby_brew"));
        net.minecraft.item.ItemStack brewArrow = potion(net.minecraft.item.Items.TIPPED_ARROW, brew);
        net.minecraft.item.ItemStack poisonArrow = potion(net.minecraft.item.Items.TIPPED_ARROW, net.minecraft.potion.Potions.POISON);
        net.minecraft.item.crafting.IRecipeType<net.minecraft.item.crafting.ICraftingRecipe> crafting = net.minecraft.item.crafting.IRecipeType.CRAFTING;
        System.out.println("[potion] shapeless water=" + id(recipes.getRecipeFor(crafting, grid(1, 1, water.copy()), level))
            + " awkward=" + id(recipes.getRecipeFor(crafting, grid(1, 1, awkward.copy()), level)));
        System.out.println("[potion] shaped water=" + id(recipes.getRecipeFor(crafting, grid(1, 2, water.copy(), stick.copy()), level))
            + " awkward=" + id(recipes.getRecipeFor(crafting, grid(1, 2, awkward.copy(), stick.copy()), level)));
        System.out.println("[potion] smelting water=" + id(recipes.getRecipeFor(net.minecraft.item.crafting.IRecipeType.SMELTING, new net.minecraft.inventory.Inventory(water.copy()), level))
            + " awkward=" + id(recipes.getRecipeFor(net.minecraft.item.crafting.IRecipeType.SMELTING, new net.minecraft.inventory.Inventory(awkward.copy()), level)));
        System.out.println("[potion] cutting brew=" + id(recipes.getRecipeFor(net.minecraft.item.crafting.IRecipeType.STONECUTTING, new net.minecraft.inventory.Inventory(brewArrow), level))
            + " poison=" + id(recipes.getRecipeFor(net.minecraft.item.crafting.IRecipeType.STONECUTTING, new net.minecraft.inventory.Inventory(poisonArrow), level)));
    }
}
