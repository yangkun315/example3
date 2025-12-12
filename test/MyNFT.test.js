const { expect } = require("chai");
const { ethers } = require("hardhat");

describe("MyNFT", function () {
  let myNFT;
  let owner;
  let addr1;
  let addr2;

  beforeEach(async function () {
    [owner, addr1, addr2] = await ethers.getSigners();

    const MyNFT = await ethers.getContractFactory("MyNFT");
    myNFT = await MyNFT.deploy(owner.address);
  });

  describe("部署", function () {
    it("应该正确设置名称和符号", async function () {
      expect(await myNFT.name()).to.equal("MyNFT");
      expect(await myNFT.symbol()).to.equal("MNFT");
    });

    it("应该将所有者设置为部署者", async function () {
      expect(await myNFT.owner()).to.equal(owner.address);
    });
  });

  describe("铸造", function () {
    it("应该允许所有者铸造 NFT", async function () {
      const tokenURI = "https://example.com/token/1";
      await expect(myNFT.mint(addr1.address, tokenURI))
        .to.emit(myNFT, "Transfer")
        .withArgs(ethers.ZeroAddress, addr1.address, 0);

      expect(await myNFT.ownerOf(0)).to.equal(addr1.address);
      expect(await myNFT.tokenURI(0)).to.equal(tokenURI);
    });

    it("应该不允许非所有者铸造", async function () {
      const tokenURI = "https://example.com/token/1";
      await expect(
        myNFT.connect(addr1).mint(addr1.address, tokenURI)
      ).to.be.revertedWithCustomError(myNFT, "OwnableUnauthorizedAccount");
    });

    it("应该正确递增 token ID", async function () {
      await myNFT.mint(addr1.address, "uri1");
      await myNFT.mint(addr2.address, "uri2");

      expect(await myNFT.ownerOf(0)).to.equal(addr1.address);
      expect(await myNFT.ownerOf(1)).to.equal(addr2.address);
      expect(await myNFT.getNextTokenId()).to.equal(2);
    });
  });
});

