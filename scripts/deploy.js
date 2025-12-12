const hre = require("hardhat");

async function main() {
  const [deployer] = await hre.ethers.getSigners();
  console.log("使用账户部署:", deployer.address);
  console.log("账户余额:", (await hre.ethers.provider.getBalance(deployer.address)).toString());

  // 部署 NFT 合约
  console.log("\n部署 MyNFT 合约...");
  const MyNFT = await hre.ethers.getContractFactory("MyNFT");
  const myNFT = await MyNFT.deploy(deployer.address);
  await myNFT.waitForDeployment();
  const myNFTAddress = await myNFT.getAddress();
  console.log("MyNFT 部署地址:", myNFTAddress);

  // 部署拍卖合约（非升级版本）
  console.log("\n部署 NFTAuction 合约...");
  const NFTAuction = await hre.ethers.getContractFactory("NFTAuction");
  const nftAuction = await NFTAuction.deploy(deployer.address);
  await nftAuction.waitForDeployment();
  const nftAuctionAddress = await nftAuction.getAddress();
  console.log("NFTAuction 部署地址:", nftAuctionAddress);

  // 部署可升级版本的拍卖合约
  console.log("\n部署 NFTAuctionV1 (UUPS) 合约...");
  const NFTAuctionV1 = await hre.ethers.getContractFactory("NFTAuctionV1");
  const nftAuctionV1 = await hre.upgrades.deployProxy(
    NFTAuctionV1,
    [deployer.address],
    { initializer: "initialize" }
  );
  await nftAuctionV1.waitForDeployment();
  const nftAuctionV1Address = await nftAuctionV1.getAddress();
  console.log("NFTAuctionV1 (代理) 部署地址:", nftAuctionV1Address);

  // 获取实现合约地址
  const implementationAddress = await hre.upgrades.erc1967.getImplementationAddress(nftAuctionV1Address);
  console.log("NFTAuctionV1 (实现) 地址:", implementationAddress);

  console.log("\n部署完成！");
  console.log("===========================================");
  console.log("合约地址汇总:");
  console.log("MyNFT:", myNFTAddress);
  console.log("NFTAuction:", nftAuctionAddress);
  console.log("NFTAuctionV1 (代理):", nftAuctionV1Address);
  console.log("NFTAuctionV1 (实现):", implementationAddress);
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });

