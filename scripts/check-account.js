const hre = require("hardhat");

/**
 * 检查账户地址和余额的脚本
 * 用法: npx hardhat run scripts/check-account.js --network sepolia
 */
async function main() {
  const network = await hre.ethers.provider.getNetwork();
  console.log("当前网络:", network.name);
  console.log("链 ID:", network.chainId.toString());
  console.log("");

  // 获取所有配置的账户
  const signers = await hre.ethers.getSigners();
  
  console.log("=".repeat(60));
  console.log("账户信息:");
  console.log("=".repeat(60));
  
  for (let i = 0; i < signers.length; i++) {
    const signer = signers[i];
    const address = signer.address;
    const balance = await hre.ethers.provider.getBalance(address);
    const balanceInEth = hre.ethers.formatEther(balance);
    
    console.log(`\n账户 ${i + 1}:`);
    console.log(`  地址: ${address}`);
    console.log(`  余额: ${balanceInEth} ETH`);
    console.log(`  余额 (Wei): ${balance.toString()}`);
    
    // 检查余额是否足够（建议至少 0.01 ETH）
    if (parseFloat(balanceInEth) < 0.01) {
      console.log(`  ⚠️  警告: 余额较低，可能不足以支付 gas 费用`);
    }
  }
  
  console.log("\n" + "=".repeat(60));
  console.log("部署账户（第一个账户）:");
  console.log("=".repeat(60));
  const deployer = signers[0];
  console.log(`地址: ${deployer.address}`);
  console.log(`余额: ${hre.ethers.formatEther(await hre.ethers.provider.getBalance(deployer.address))} ETH`);
  
  // 如果是在测试网，提供水龙头链接
  if (network.chainId === 11155111n) {
    console.log("\n💡 提示: 如果余额不足，可以从以下水龙头获取测试网 ETH:");
    console.log("   - https://sepoliafaucet.com/");
    console.log("   - https://faucet.quicknode.com/ethereum/sepolia");
  }
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });

